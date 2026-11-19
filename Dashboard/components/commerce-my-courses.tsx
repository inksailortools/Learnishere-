"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CirclePlay,
  Clock3,
  Download,
  ExternalLink,
  Eye,
  FileText,
  GraduationCap,
  LoaderCircle,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  X,
} from "lucide-react";
import { api } from "./commerce-manager";
import {
  formatBytes,
  MuxStatusBadge,
  type S3DocumentRecord,
  type SignedPlaybackBundle,
} from "./mux-video-manager";

const MuxPlayer = dynamic(() => import("@mux/mux-player-react"), { ssr: false });

const DEFAULT_PLAYBACK_RATES: number[] = [0.5, 0.75, 1, 1.25, 1.5, 2];
const PLAYER_STYLE = { width: "100%", height: "100%" };

export type WatermarkData = {
  student_id: number;
  student_name: string;
  student_email: string;
  client_ip?: string;
  session_nonce?: string;
  issued_at?: string;
  drm_protected?: boolean;
};

export type SecurityConfig = {
  screen_capture_protection: boolean;
  dynamic_watermark: boolean;
  watermark_interval_seconds: number;
  drm_supported_schemes: string[];
  download_allowed: boolean;
};

// GPU-isolated watermark component to prevent video texture composite redraws
function DynamicWatermark({ watermark }: { watermark: WatermarkData | null }) {
  const [quadrant, setQuadrant] = useState(4);
  const [jitter, setJitter] = useState({ x: 0, y: 0 });

  useEffect(() => {
    const moveInterval = setInterval(() => {
      setQuadrant((prev) => {
        let next = Math.floor(Math.random() * 9);
        while (next === prev) {
          next = Math.floor(Math.random() * 9);
        }
        return next;
      });
      setJitter({
        x: Math.floor(Math.random() * 24) - 12,
        y: Math.floor(Math.random() * 18) - 9,
      });
    }, 14000);
    return () => clearInterval(moveInterval);
  }, []);

  if (!watermark) return null;

  const positions = [
    "top-4 left-4",
    "top-4 left-1/2 -translate-x-1/2",
    "top-4 right-4",
    "top-1/2 -translate-y-1/2 left-4",
    "top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2",
    "top-1/2 -translate-y-1/2 right-4",
    "bottom-12 left-4",
    "bottom-12 left-1/2 -translate-x-1/2",
    "bottom-12 right-4",
  ];
  const posStyle = positions[quadrant] || positions[4];

  return (
    <div
      className="pointer-events-none absolute inset-0 z-30 select-none overflow-hidden"
      aria-hidden="true"
      style={{ willChange: "transform" }}
    >
      {/* Repeating diagonal background forensic watermark */}
      <div className="pointer-events-none absolute inset-0 flex flex-wrap items-center justify-around opacity-[0.045] rotate-[-25deg] scale-150">
        {Array.from({ length: 12 }).map((_, i) => (
          <div key={i} className="m-8 whitespace-nowrap font-mono text-[11px] font-bold tracking-widest text-white">
            LEARNISPHERE · {watermark.student_email} · ID #{watermark.student_id} · PROTECTED STREAM
          </div>
        ))}
      </div>

      {/* Floating dynamic moving badge */}
      <div
        className={`absolute transition-all duration-1000 ease-in-out ${posStyle}`}
        style={{
          transform: `translate3d(${jitter.x}px, ${jitter.y}px, 0)`,
          willChange: "transform",
        }}
      >
        <div className="space-y-0.5 rounded-lg border border-white/20 bg-black/60 px-2.5 py-1.5 font-mono text-[9px] text-white/70 shadow-2xl backdrop-blur-sm">
          <div className="flex items-center gap-1.5 font-semibold text-white/85">
            <span className="inline-block size-1.5 rounded-full bg-emerald-400 animate-pulse" />
            <span>{watermark.student_name}</span>
            <span className="text-white/40">·</span>
            <span>ID #{watermark.student_id}</span>
          </div>
          <div className="max-w-[220px] truncate text-[8px] text-white/50">{watermark.student_email}</div>
          <div className="flex items-center justify-between gap-3 pt-0.5 text-[7px] text-white/40">
            <span>{watermark.issued_at ? new Date(watermark.issued_at).toLocaleTimeString() : "Session Active"}</span>
            {watermark.client_ip && <span>IP: {watermark.client_ip}</span>}
          </div>
        </div>
      </div>
    </div>
  );
}

type LessonProgressRecord = {
  last_watched_position: number;
  total_watch_time: number;
  completion_percentage: number;
  completed: boolean;
  completed_at: string | null;
  last_watched_at: string | null;
};

type Lesson = {
  id: number;
  title: string;
  description: string;
  type: string;
  duration: string;
  is_preview: boolean;
  is_required?: boolean;
  download_allowed?: boolean;
  completion_rule?: string;
  preview_available: boolean;
  video_status?: "waiting_for_upload" | "uploading" | "processing" | "ready" | "errored" | "cancelled" | null;
  video_ready?: boolean;
  video_duration_seconds?: number | null;
  video_aspect_ratio?: string;
  documents?: S3DocumentRecord[];
  progress?: LessonProgressRecord;
};

type CourseModule = {
  id: number;
  title: string;
  description: string;
  lessons: Lesson[];
};

export type EnrolledCourse = {
  id: number;
  slug: string;
  title: string;
  category: string;
  qualification: string;
  description: string;
  image: string;
  duration: string;
  difficulty: string;
  enrollment_id: number;
  enrolled_at: string;
  bundle_name?: string | null;
  bundle_slug?: string | null;
  progress_percentage?: number;
  completed_lessons_count?: number;
  total_lessons_count?: number;
  total_watch_time_seconds?: number;
  course_documents?: S3DocumentRecord[];
  instructor: { name: string; bio: string; image: string };
  modules: CourseModule[];
};

type LessonResource = {
  id: number;
  title: string;
  description: string;
  content?: string;
  type: string;
  duration: string;
  download_allowed?: boolean;
  completion_rule?: string;
  resource_url: string;
  available: boolean;
  has_mux_video?: boolean;
  video_status?: string | null;
  video_ready?: boolean;
  video_duration_seconds?: number | null;
  video_aspect_ratio?: string;
  documents?: S3DocumentRecord[];
  progress?: LessonProgressRecord;
};

export function getCourseStatus(course: EnrolledCourse): "Not Started" | "In Progress" | "Completed" {
  const pct = course.progress_percentage ?? 0;
  const completed = course.completed_lessons_count ?? 0;
  if (pct >= 100 || (course.total_lessons_count && completed >= course.total_lessons_count)) {
    return "Completed";
  }
  const hasAnyActivity =
    pct > 0 ||
    completed > 0 ||
    (course.total_watch_time_seconds ?? 0) > 0 ||
    course.modules.some((m) =>
      m.lessons.some(
        (l) =>
          Boolean(l.progress?.completed) ||
          (l.progress?.completion_percentage ?? 0) > 0 ||
          (l.progress?.last_watched_position ?? 0) > 0,
      ),
    );
  return hasAnyActivity ? "In Progress" : "Not Started";
}

export function getCourseLastAccessed(course: EnrolledCourse): string | null {
  let latest = 0;
  for (const mod of course.modules) {
    for (const item of mod.lessons) {
      const ts = item.progress?.last_watched_at || item.progress?.completed_at;
      if (ts) {
        const parsed = Date.parse(ts);
        if (!Number.isNaN(parsed) && parsed > latest) latest = parsed;
      }
    }
  }
  return latest > 0 ? new Date(latest).toISOString() : null;
}

function formatTime(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds < 0) {
    return "00:00";
  }
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function formatStudyTime(seconds: number | undefined): string {
  if (!seconds || seconds <= 0) return "0m";
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.max(1, Math.round((seconds % 3600) / 60));
  if (hrs > 0) return `${hrs}h ${mins}m`;
  return `${mins}m`;
}

export async function loadMyCourses() {
  const response = await fetch("/api/enrollments/my-courses/", {
    credentials: "same-origin",
  });
  const data = (await response.json().catch(() => ({}))) as {
    results?: EnrolledCourse[];
    detail?: string;
  };
  if (!response.ok) throw new Error(data.detail || "Your enrolled courses could not be loaded.");
  if (!Array.isArray(data.results)) throw new Error("The course service returned invalid data.");
  return data.results;
}

export interface StudentActivityAnalytics {
  streak: {
    current_streak: number;
    longest_streak: number;
    is_active_today: boolean;
    today_minutes: number;
    daily_goal_minutes: number;
    goal_progress_pct: number;
    streak_alive: boolean;
  };
  weekly_activity: {
    days: Array<{
      day: string;
      date: string;
      minutes: number;
      hours: number;
      lessons_completed: number;
      active: boolean;
      is_today: boolean;
      is_future: boolean;
    }>;
    total_minutes: number;
    total_hours: number;
    active_days_this_week: number;
  };
  heatmap: {
    cells: Array<{
      index: number;
      date: string;
      minutes: number;
      lessons: number;
      level: number;
    }>;
    active_days_count: number;
    total_cells: number;
    weeks_count: number;
  };
  milestones: {
    overall_progress: number;
    completed_lessons: number;
    total_lessons: number;
    completed_courses: number;
    total_enrolled: number;
    current_milestone: {
      id: number;
      tier: number;
      title: string;
      badge: string;
      target_pct: number;
      min_lessons: number;
      description: string;
      achieved: boolean;
    } | null;
    next_milestone: {
      id: number;
      tier: number;
      title: string;
      badge: string;
      target_pct: number;
      min_lessons: number;
      description: string;
      achieved: boolean;
    } | null;
    lessons_to_next: number;
    all_milestones: Array<{
      id: number;
      tier: number;
      title: string;
      badge: string;
      target_pct: number;
      min_lessons: number;
      description: string;
      achieved: boolean;
    }>;
  };
}

export async function loadStudentActivityAnalytics(): Promise<StudentActivityAnalytics> {
  const response = await fetch("/api/enrollments/activity-analytics/", {
    credentials: "same-origin",
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.detail || "Your activity analytics could not be loaded.");
  return data as StudentActivityAnalytics;
}

export default function CommerceMyCourses({
  initialCourseSlug,
  onProgressUpdated,
}: {
  initialCourseSlug?: string | null;
  onProgressUpdated?: () => void;
} = {}) {
  const [courses, setCourses] = useState<EnrolledCourse[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<EnrolledCourse | null>(null);
  const [lesson, setLesson] = useState<LessonResource | null>(null);
  const [lessonLoading, setLessonLoading] = useState(false);
  const [lessonError, setLessonError] = useState("");
  const [playback, setPlayback] = useState<SignedPlaybackBundle | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [resumeStartTime, setResumeStartTime] = useState(0);
  const [savingProgress, setSavingProgress] = useState(false);
  const [quizAnswers, setQuizAnswers] = useState<Record<number, number>>({});
  const [quizSubmitted, setQuizSubmitted] = useState(false);
  const [activePdf, setActivePdf] = useState<{
    doc: S3DocumentRecord;
    url: string;
    expiresAt: number;
    watermark?: WatermarkData | null;
  } | null>(null);
  const [pdfError, setPdfError] = useState("");
  const [watermark, setWatermark] = useState<WatermarkData | null>(null);
  const [securityConfig, setSecurityConfig] = useState<SecurityConfig | null>(null);
  const [isScreenCapturePaused, setIsScreenCapturePaused] = useState(false);
  const [securityNotice, setSecurityNotice] = useState("");
  const noticeTimerRef = useRef<NodeJS.Timeout | null>(null);

  const triggerSecurityNotice = useCallback((msg: string) => {
    setSecurityNotice(msg);
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = setTimeout(() => {
      setSecurityNotice("");
    }, 4500);
  }, []);

  // Active playback tracking refs (prevents sending API request every second & avoids counting idle time)
  const currentPositionRef = useRef<number>(0);
  const durationRef = useRef<number>(0);
  const accumulatedWatchSecondsRef = useRef<number>(0);
  const lastTickTimestampRef = useRef<number | null>(null);
  const lastSyncTimestampRef = useRef<number>(0);
  const isPlayingRef = useRef<boolean>(false);
  const activeContextRef = useRef<{ enrollmentId: number; lessonId: number } | null>(null);
  const lastSecondRef = useRef<number>(-1);
  const playbackCacheRef = useRef<
    Map<
      string,
      {
        playback: SignedPlaybackBundle;
        watermark?: WatermarkData;
        security?: SecurityConfig;
        cachedAt: number;
      }
    >
  >(new Map());

  // Stable token and metadata memoization to prevent MuxPlayer buffer resets
  const playerTokens = useMemo(() => {
    if (!playback) return undefined;
    return {
      playback: playback.playback_token,
      thumbnail: playback.thumbnail_token,
      storyboard: playback.storyboard_token,
    };
  }, [playback?.playback_token, playback?.thumbnail_token, playback?.storyboard_token]);

  const playerMetadata = useMemo(() => {
    if (!lesson) return undefined;
    return {
      video_id: String(lesson.id),
      video_title: lesson.title,
    };
  }, [lesson?.id, lesson?.title]);

  const applyProgressUpdate = useCallback(
    (
      enrollmentId: number,
      lessonId: number,
      updatedProgress: LessonProgressRecord,
      courseStats?: {
        progress_percentage: number;
        completed_lessons_count: number;
        total_lessons_count: number;
        total_watch_time_seconds: number;
      },
    ) => {
      setLesson((current) =>
        current && current.id === lessonId ? { ...current, progress: updatedProgress } : current,
      );
      setCourses((prevCourses) =>
        prevCourses.map((course) => {
          if (course.enrollment_id !== enrollmentId) return course;
          return {
            ...course,
            ...(courseStats || {}),
            modules: course.modules.map((mod) => ({
              ...mod,
              lessons: mod.lessons.map((item) =>
                item.id === lessonId ? { ...item, progress: updatedProgress } : item,
              ),
            })),
          };
        }),
      );
      setSelected((prevSelected) => {
        if (!prevSelected || prevSelected.enrollment_id !== enrollmentId) return prevSelected;
        return {
          ...prevSelected,
          ...(courseStats || {}),
          modules: prevSelected.modules.map((mod) => ({
            ...mod,
            lessons: mod.lessons.map((item) =>
              item.id === lessonId ? { ...item, progress: updatedProgress } : item,
            ),
          })),
        };
      });
    },
    [],
  );

  const flushProgress = useCallback(
    async (options?: { completed?: boolean; force?: boolean }) => {
      const ctx = activeContextRef.current;
      if (!ctx) return;

      const delta = Math.min(60, Math.round(accumulatedWatchSecondsRef.current));
      const pos = Math.max(0, Number(currentPositionRef.current.toFixed(2)));
      const dur = durationRef.current > 0 ? Number(durationRef.current.toFixed(2)) : undefined;

      if (!options?.force && !options?.completed && delta < 2 && Date.now() - lastSyncTimestampRef.current < 8000) {
        return;
      }

      accumulatedWatchSecondsRef.current = 0;
      lastSyncTimestampRef.current = Date.now();
      setSavingProgress(true);
      try {
        const res = await api<{
          progress: LessonProgressRecord;
          course_progress: {
            progress_percentage: number;
            completed_lessons_count: number;
            total_lessons_count: number;
            total_watch_time_seconds: number;
          };
        }>(`enrollments/my-courses/${ctx.enrollmentId}/lessons/${ctx.lessonId}/progress/`, {
          method: "POST",
          body: JSON.stringify({
            position_seconds: pos,
            watch_time_delta: delta,
            duration_seconds: dur,
            ...(options?.completed ? { completed: true } : {}),
          }),
        });
        applyProgressUpdate(ctx.enrollmentId, ctx.lessonId, res.progress, res.course_progress);
        onProgressUpdated?.();
      } catch (reason) {
        if (options?.completed) {
          setLessonError(
            reason instanceof Error ? reason.message : "Could not mark lesson complete.",
          );
        }
      } finally {
        setSavingProgress(false);
      }
    },
    [applyProgressUpdate],
  );

  const openLesson = useCallback(
    async (course: EnrolledCourse, item: Lesson) => {
      if (activeContextRef.current) {
        await flushProgress({ force: true });
      }
      setLesson(null);
      setPlayback(null);
      setLessonError("");
      setActivePdf(null);
      setPdfError("");
      setQuizAnswers({});
      setQuizSubmitted(false);
      setLessonLoading(true);
      isPlayingRef.current = false;
      lastTickTimestampRef.current = null;
      accumulatedWatchSecondsRef.current = 0;

      try {
        const response = await fetch(
          `/api/enrollments/my-courses/${course.enrollment_id}/lessons/${item.id}/`,
          { credentials: "same-origin" },
        );
        const data = (await response.json().catch(() => ({}))) as {
          lesson?: LessonResource;
          detail?: string;
        };
        if (!response.ok || !data.lesson) {
          throw new Error(data.detail || "This lesson could not be opened.");
        }

        const loadedLesson = data.lesson;
        const savedPos = loadedLesson.progress?.last_watched_position ?? item.progress?.last_watched_position ?? 0;
        const isCompleted = Boolean(loadedLesson.progress?.completed ?? item.progress?.completed);
        const videoDuration = loadedLesson.video_duration_seconds ?? 0;
        // If already completed or within 4 seconds of the end, start from 0:00 for re-watching
        const initialStart = isCompleted || (videoDuration > 0 && savedPos >= videoDuration - 4) ? 0 : savedPos;

        currentPositionRef.current = initialStart;
        durationRef.current = videoDuration;
        setCurrentTime(initialStart);
        setDuration(videoDuration);
        setResumeStartTime(initialStart);
        activeContextRef.current = { enrollmentId: course.enrollment_id, lessonId: item.id };
        setLesson(loadedLesson);

        // If lesson uses Mux Video and is ready, request or reuse short-lived signed playback token bundle
        if (loadedLesson.has_mux_video && loadedLesson.video_ready) {
          const cacheKey = `${course.enrollment_id}-${item.id}`;
          const cached = playbackCacheRef.current.get(cacheKey);
          const isCacheFresh = cached && Date.now() - cached.cachedAt < 50 * 60 * 1000;

          if (isCacheFresh) {
            setPlayback(cached.playback);
            if (cached.watermark) setWatermark(cached.watermark);
            if (cached.security) setSecurityConfig(cached.security);
          } else {
            const tokenRes = await api<{
              playback: SignedPlaybackBundle;
              progress: LessonProgressRecord;
              watermark?: WatermarkData;
              security?: SecurityConfig;
            }>(
              `enrollments/my-courses/${course.enrollment_id}/lessons/${item.id}/playback-token/`,
              { method: "POST", body: JSON.stringify({}) },
            );
            playbackCacheRef.current.set(cacheKey, {
              playback: tokenRes.playback,
              watermark: tokenRes.watermark,
              security: tokenRes.security,
              cachedAt: Date.now(),
            });
            setPlayback(tokenRes.playback);
            if (tokenRes.watermark) setWatermark(tokenRes.watermark);
            if (tokenRes.security) setSecurityConfig(tokenRes.security);
            if (tokenRes.progress) {
              const progPos = tokenRes.progress.last_watched_position || 0;
              const progDone = Boolean(tokenRes.progress.completed);
              const cleanStartAt =
                progDone || (videoDuration > 0 && progPos >= videoDuration - 4) ? 0 : progPos;
              currentPositionRef.current = cleanStartAt;
              setCurrentTime(cleanStartAt);
              setResumeStartTime(cleanStartAt);
            }
          }
        }
      } catch (reason) {
        setLessonError(reason instanceof Error ? reason.message : "This lesson could not be opened.");
      } finally {
        setLessonLoading(false);
      }
    },
    [flushProgress],
  );

  useEffect(() => {
    let active = true;
    loadMyCourses()
      .then(
        (results) => {
          if (!active) return;
          setCourses(results);
          const urlSlug =
            initialCourseSlug ||
            (typeof window !== "undefined"
              ? new URLSearchParams(window.location.search).get("course")
              : null);
          const targetCourse =
            (urlSlug ? results.find((c) => c.slug === urlSlug) : null) ??
            results[0] ??
            null;
          setSelected(targetCourse);
          if (targetCourse) {
            const allCourseLessons = targetCourse.modules.flatMap((m) => m.lessons);
            const resumeTarget =
              allCourseLessons.find((l) => !l.progress?.completed && (l.progress?.last_watched_position ?? 0) > 0) ??
              allCourseLessons.find((l) => !l.progress?.completed) ??
              allCourseLessons[0];
            if (resumeTarget) {
              void openLesson(targetCourse, resumeTarget);
            }
          }
        },
        (reason: unknown) => {
          if (active) setError(reason instanceof Error ? reason.message : "Your courses could not be loaded.");
        },
      )
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [initialCourseSlug]);

  // Keystroke & Screenshot shortcut interception
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // PrintScreen key
      if (e.key === "PrintScreen" || e.keyCode === 44) {
        e.preventDefault();
        e.stopPropagation();
        triggerSecurityNotice("Screenshots are disabled on protected course content.");
        return false;
      }

      // Windows Snipping tool: Win + Shift + S / Ctrl + Shift + S
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && (e.key === "S" || e.key === "s")) {
        e.preventDefault();
        e.stopPropagation();
        triggerSecurityNotice("Screen clipping shortcut is disabled on protected content.");
        return false;
      }

      // macOS Screen Capture: Cmd + Shift + 3 / 4 / 5
      if (e.metaKey && e.shiftKey && (e.key === "3" || e.key === "4" || e.key === "5")) {
        e.preventDefault();
        e.stopPropagation();
        triggerSecurityNotice("macOS screenshot shortcuts are disabled on protected course content.");
        return false;
      }

      // Print page: Ctrl + P / Cmd + P
      if ((e.ctrlKey || e.metaKey) && (e.key === "p" || e.key === "P")) {
        e.preventDefault();
        e.stopPropagation();
        triggerSecurityNotice("Document and page printing is prohibited on protected materials.");
        return false;
      }

      // Save page: Ctrl + S / Cmd + S
      if ((e.ctrlKey || e.metaKey) && (e.key === "s" || e.key === "S")) {
        e.preventDefault();
        e.stopPropagation();
        triggerSecurityNotice("Saving offline copies is restricted for protected course media.");
        return false;
      }

      // Developer Tools: F12 or Ctrl+Shift+I / Ctrl+Shift+J / Ctrl+Shift+C / Cmd+Alt+I
      if (
        e.key === "F12" ||
        ((e.ctrlKey || e.metaKey) &&
          e.shiftKey &&
          (e.key === "I" || e.key === "i" || e.key === "J" || e.key === "j" || e.key === "C" || e.key === "c"))
      ) {
        e.preventDefault();
        e.stopPropagation();
        triggerSecurityNotice("Developer inspection tools are disabled on protected content.");
        return false;
      }
    };

    window.addEventListener("keydown", handleKeyDown, true);
    return () => {
      window.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [triggerSecurityNotice]);

  // Tab visibility screen capture guard (pauses playback when user switches tabs or minimizes browser)
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        if (isPlayingRef.current) {
          setIsScreenCapturePaused(true);
        }
        isPlayingRef.current = false;
        lastTickTimestampRef.current = null;
        void flushProgress({ force: true });
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      void flushProgress({ force: true });
    };
  }, [flushProgress]);

  const orderedLessons = useMemo(
    () => (selected ? selected.modules.flatMap((m) => m.lessons) : []),
    [selected],
  );
  const currentLessonIndex = useMemo(
    () => (lesson ? orderedLessons.findIndex((item) => item.id === lesson.id) : -1),
    [orderedLessons, lesson],
  );
  const previousLesson = currentLessonIndex > 0 ? orderedLessons[currentLessonIndex - 1] : null;
  const nextLesson =
    currentLessonIndex >= 0 && currentLessonIndex < orderedLessons.length - 1
      ? orderedLessons[currentLessonIndex + 1]
      : null;

  const openS3Document = async (doc: S3DocumentRecord, download = false) => {
    if (!selected) return;
    setPdfError("");
    try {
      const query = download ? "?download=1" : "";
      const res = await api<{
        document: S3DocumentRecord;
        access: { url: string; expires_at: number };
        watermark?: WatermarkData;
      }>(
        `enrollments/my-courses/${selected.enrollment_id}/documents/${doc.id}/access/${query}`,
      );
      if (download) {
        window.open(res.access.url, "_blank", "noopener,noreferrer");
      } else {
        setActivePdf({
          doc: res.document,
          url: res.access.url,
          expiresAt: res.access.expires_at,
          watermark: res.watermark || watermark,
        });
      }
    } catch (reason) {
      setPdfError(
        reason instanceof Error ? reason.message : "Could not generate a secure access link for this resource.",
      );
    }
  };

  if (loading) {
    return (
      <section className="glass-card rounded-2xl border border-white/10 p-8 text-center">
        <LoaderCircle className="mx-auto animate-spin text-[#2bffff]" size={22} />
        <p className="mt-3 text-sm text-white/55">Loading your verified enrolments…</p>
      </section>
    );
  }

  if (error) {
    return (
      <section className="glass-card rounded-2xl border border-red-400/20 p-6" role="alert">
        <h2 className="text-lg font-bold">Courses could not be loaded</h2>
        <p className="mt-2 text-sm text-white/55">{error}</p>
        <button
          className="mt-4 rounded-xl border border-white/10 px-4 py-2 text-xs font-bold"
          onClick={() => window.location.reload()}
        >
          Try again
        </button>
      </section>
    );
  }

  if (!courses.length) {
    return (
      <section className="glass-card rounded-2xl border border-white/10 p-8 text-center">
        <GraduationCap className="mx-auto text-[#2bffff]" size={28} />
        <h2 className="mt-4 text-xl font-bold">No purchased courses yet</h2>
        <p className="mx-auto mt-2 max-w-lg text-sm text-white/50">
          Courses appear here after Django verifies a successful payment. Orders and browser success messages never grant course access by themselves.
        </p>
        <a
          className="mt-5 inline-flex rounded-xl bg-[#2bffff] px-4 py-2.5 text-xs font-bold text-black"
          href="/courses"
        >
          Browse courses
        </a>
      </section>
    );
  }

  const allLessonDocs = [
    ...(lesson?.documents || []),
    ...(selected?.course_documents || []),
  ];

  return (
    <div className="space-y-5">
      {securityNotice && (
        <div
          className="fixed top-5 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2.5 rounded-xl border border-amber-400/40 bg-black/95 px-4 py-2.5 shadow-2xl text-xs font-semibold text-amber-200 backdrop-blur-md animate-in fade-in"
          role="status"
        >
          <ShieldAlert size={16} className="text-amber-400 shrink-0" />
          <span>{securityNotice}</span>
        </div>
      )}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[.18em] text-[#2bffff]/70">
            Student learning space
          </p>
          <h2 className="mt-2 text-3xl font-bold">My Courses</h2>
          <p className="mt-2 max-w-2xl text-sm text-white/50">
            Only verified, active enrolments from your account are shown here.
          </p>
        </div>
        {selected && (
          <div className="glass-card flex items-center gap-4 rounded-2xl border border-white/10 px-4 py-3">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-white/40">
                Course Progress
              </p>
              <p className="mt-0.5 text-lg font-extrabold text-[#2bffff]">
                {selected.progress_percentage ?? 0}%{" "}
                <span className="text-xs font-normal text-white/50">
                  ({selected.completed_lessons_count ?? 0}/{selected.total_lessons_count ?? 0} lessons)
                </span>
              </p>
            </div>
            <div className="border-l border-white/10 pl-4">
              <p className="text-[10px] font-bold uppercase tracking-wider text-white/40">
                Verified Watch Time
              </p>
              <p className="mt-0.5 text-sm font-bold text-white/85">
                {formatStudyTime(selected.total_watch_time_seconds)}
              </p>
            </div>
          </div>
        )}
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(320px,.85fr)_minmax(0,1.45fr)]">
        {/* Left column: Enrolled courses & curriculum navigation */}
        <div className="space-y-4">
          {courses.map((course) => {
            const isSelected = selected?.enrollment_id === course.enrollment_id;
            const coursePct = course.progress_percentage ?? 0;
            const status = getCourseStatus(course);
            const lastAccessed = getCourseLastAccessed(course);
            const completedLessons = course.completed_lessons_count ?? 0;
            const totalLessons =
              course.total_lessons_count ??
              course.modules.reduce((acc, m) => acc + m.lessons.length, 0);
            const statusStyle =
              status === "Completed"
                ? "border-emerald-400/30 bg-emerald-400/10 text-emerald-300"
                : status === "In Progress"
                  ? "border-[#aa89ed]/35 bg-[#aa89ed]/15 text-[#c8b0f3]"
                  : "border-white/15 bg-white/[.04] text-white/60";
            return (
              <article
                className={`glass-card overflow-hidden rounded-2xl border transition ${
                  isSelected ? "border-[#aa89ed]/45 shadow-[0_0_32px_rgba(170,137,237,.12)]" : "border-white/10"
                }`}
                key={course.enrollment_id}
              >
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    setSelected(course);
                    const allLessons = course.modules.flatMap((m) => m.lessons);
                    const resumeTarget =
                      allLessons.find((l) => !l.progress?.completed && (l.progress?.last_watched_position ?? 0) > 0) ??
                      allLessons.find((l) => !l.progress?.completed) ??
                      allLessons[0];
                    if (resumeTarget) {
                      void openLesson(course, resumeTarget);
                    } else {
                      setLesson(null);
                      setPlayback(null);
                      setLessonError("");
                    }
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      event.currentTarget.click();
                    }
                  }}
                  className="flex w-full cursor-pointer flex-col gap-3.5 p-4 text-left sm:p-5"
                >
                  <div className="flex items-start gap-4">
                    {course.image ? (
                      <img className="h-20 w-28 shrink-0 rounded-xl object-cover" src={course.image} alt="" />
                    ) : (
                      <span className="grid h-20 w-28 shrink-0 place-items-center rounded-xl bg-[#aa89ed]/10 text-[#c8b0f3]">
                        <BookOpen size={22} />
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[9px] font-bold uppercase tracking-widest text-[#c8b0f3]">
                          {course.category} · {course.qualification}
                        </span>
                        <div className="flex items-center gap-1.5">
                          {course.bundle_name && (
                            <span className="rounded-full border border-indigo-400/35 bg-indigo-400/15 px-2 py-0.5 text-[9px] font-bold text-indigo-200">
                              Bundle · {course.bundle_name}
                            </span>
                          )}
                          <span className={`rounded-full border px-2 py-0.5 text-[9px] font-bold ${statusStyle}`}>
                            {status}
                          </span>
                        </div>
                      </div>
                      <h3 className="mt-1 truncate text-sm font-bold text-white">{course.title}</h3>
                      <p className="mt-0.5 text-[11px] text-white/60">
                        Instructor: <b className="font-semibold text-white/85">{course.instructor?.name || "LearnIsphere Faculty"}</b>
                      </p>
                      <p className="mt-1 text-[10px] text-white/45">
                        {completedLessons}/{totalLessons} lessons completed ·{" "}
                        {lastAccessed
                          ? `Last accessed ${new Date(lastAccessed).toLocaleDateString()}`
                          : `Enrolled ${new Date(course.enrolled_at).toLocaleDateString()}`}
                      </p>
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="text-white/55">Course progress</span>
                      <span className="font-bold text-[#c8b0f3]">{coursePct}%</span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                      <span
                        className="block h-full rounded-full bg-gradient-to-r from-[#787fda] to-[#aa89ed] transition-all"
                        style={{ width: `${coursePct}%` }}
                      />
                    </div>
                  </div>
                  <div className="flex items-center justify-between pt-1">
                    <span className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#787fda] to-[#aa89ed] px-3.5 py-1.5 text-[11px] font-bold text-white">
                      <CirclePlay size={13} />
                      {status === "Not Started"
                        ? "Start Learning"
                        : status === "Completed"
                          ? "Review Course"
                          : "Continue Learning"}
                    </span>
                    <ChevronDown
                      size={16}
                      className={isSelected ? "rotate-180 text-[#c8b0f3]" : "text-white/40"}
                    />
                  </div>
                </div>
                {isSelected && (
                  <div className="border-t border-white/[.08] px-4 pb-5 pt-4 sm:px-5">
                    <p className="text-xs leading-6 text-white/55">{course.description}</p>
                    <div className="mt-3 flex flex-wrap gap-3 text-[10px] text-white/45">
                      {course.duration && <span>{course.duration}</span>}
                      {course.difficulty && <span>{course.difficulty}</span>}
                      {course.instructor?.name && <span>Instructor: {course.instructor.name}</span>}
                    </div>
                    <div className="mt-4 space-y-3">
                      {course.modules.length ? (
                        course.modules.map((module, index) => (
                          <details
                            className="rounded-xl border border-white/[.08] bg-black/10"
                            key={module.id}
                            open={index === 0 || module.lessons.some((l) => l.id === lesson?.id)}
                          >
                            <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3">
                              <span className="text-[10px] font-bold text-[#2bffff]/70">
                                {String(index + 1).padStart(2, "0")}
                              </span>
                              <span className="flex-1 text-xs font-bold">{module.title}</span>
                              <span className="text-[9px] text-white/35">
                                {module.lessons.filter((l) => l.progress?.completed).length}/
                                {module.lessons.length} lessons
                              </span>
                            </summary>
                            <div className="border-t border-white/[.06] px-4 py-2">
                              {module.description && (
                                <p className="py-2 text-[10px] leading-5 text-white/45">
                                  {module.description}
                                </p>
                              )}
                              {module.lessons.map((item) => {
                                const isActive = lesson?.id === item.id;
                                const isDone = Boolean(item.progress?.completed);
                                const pct = item.progress?.completion_percentage ?? 0;
                                return (
                                  <button
                                    className={`flex w-full items-center gap-3 border-t border-white/[.05] px-2 py-3 text-left transition first:border-0 rounded-lg ${
                                      isActive ? "bg-[#2bffff]/10 text-[#2bffff]" : "hover:bg-white/[.03]"
                                    }`}
                                    key={item.id}
                                    onClick={() => void openLesson(course, item)}
                                  >
                                    {isDone ? (
                                      <CheckCircle2 size={15} className="shrink-0 text-emerald-400" />
                                    ) : (
                                      <CirclePlay
                                        size={15}
                                        className={`shrink-0 ${
                                          isActive || item.is_preview ? "text-[#2bffff]" : "text-white/35"
                                        }`}
                                      />
                                    )}
                                    <span className="min-w-0 flex-1">
                                      <span className="block truncate text-[11px] font-semibold">
                                        {item.title}
                                      </span>
                                      <span className="mt-1 flex flex-wrap items-center gap-2 text-[9px] text-white/40">
                                        <span>
                                          {item.type} {item.duration && `· ${item.duration}`}
                                        </span>
                                        {pct > 0 && !isDone && (
                                          <span className="text-[#2bffff]">· {pct}% watched</span>
                                        )}
                                        {item.progress?.last_watched_position ? (
                                          <span>
                                            · Resume at {formatTime(item.progress.last_watched_position)}
                                          </span>
                                        ) : null}
                                      </span>
                                    </span>
                                    {isDone ? (
                                      <span className="text-[9px] font-bold text-emerald-300">Done</span>
                                    ) : item.video_status && item.video_status !== "ready" ? (
                                      <MuxStatusBadge status={item.video_status} />
                                    ) : null}
                                  </button>
                                );
                              })}
                              {!module.lessons.length && (
                                <p className="py-3 text-[10px] text-white/40">
                                  Lessons are being prepared for this module.
                                </p>
                              )}
                            </div>
                          </details>
                        ))
                      ) : (
                        <p className="rounded-xl border border-white/[.08] p-4 text-xs text-white/45">
                          The course team has not published lessons yet.
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>

        {/* Right column: Professional Mux Course Player, Progress & S3 PDF Viewer */}
        <section className="glass-card h-fit rounded-2xl border border-white/10 p-4 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[10px] font-bold uppercase tracking-widest text-[#2bffff]/70">
              Lesson Learning Player
            </p>
            {lesson && (
              <div className="flex items-center gap-2">
                {savingProgress && (
                  <span className="text-[10px] text-white/40">Saving progress…</span>
                )}
                {lesson.progress?.completed ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/25 bg-emerald-400/10 px-2.5 py-1 text-[10px] font-bold text-emerald-300">
                    <CheckCircle2 size={12} /> Completed
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full border border-[#2bffff]/25 bg-[#2bffff]/10 px-2.5 py-1 text-[10px] font-bold text-[#2bffff]">
                    <Clock3 size={12} /> {lesson.progress?.completion_percentage ?? 0}% complete
                  </span>
                )}
              </div>
            )}
          </div>

          {lessonLoading ? (
            <div className="grid aspect-video w-full place-items-center rounded-2xl border border-white/10 bg-black/50 p-6 text-center">
              <div>
                <LoaderCircle className="mx-auto animate-spin text-[#2bffff]" size={26} />
                <p className="mt-3 text-xs font-semibold text-white/70">
                  Verifying enrolment and generating signed playback token…
                </p>
              </div>
            </div>
          ) : lessonError ? (
            <div
              className="rounded-2xl border border-red-400/20 bg-red-400/5 p-5 space-y-3"
              role="alert"
            >
              <div className="flex items-center gap-2 text-red-300">
                <AlertTriangle size={18} />
                <h3 className="text-sm font-bold">Playback unavailable</h3>
              </div>
              <p className="text-xs text-red-200/90">{lessonError}</p>
              {selected && lesson && (
                <button
                  type="button"
                  onClick={() => {
                    const found = orderedLessons.find((l) => l.id === lesson.id);
                    if (found) void openLesson(selected, found);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 px-3 py-2 text-xs font-bold text-white"
                >
                  <RefreshCw size={13} /> Retry
                </button>
              )}
            </div>
          ) : lesson ? (
            <>
              <div>
                <h3 className="text-xl font-bold">{lesson.title}</h3>
                {lesson.description && (
                  <p className="mt-1.5 text-xs leading-relaxed text-white/55">
                    {lesson.description}
                  </p>
                )}
              </div>

              {/* Video Player Area */}
              {lesson.type === "video" ? (
                lesson.has_mux_video ? (
                  lesson.video_status === "processing" ||
                  lesson.video_status === "uploading" ||
                  lesson.video_status === "waiting_for_upload" ? (
                    <div className="grid aspect-video w-full place-items-center rounded-2xl border border-amber-400/20 bg-amber-400/5 p-6 text-center">
                      <div className="max-w-md space-y-2">
                        <LoaderCircle className="mx-auto animate-spin text-amber-300" size={28} />
                        <h4 className="text-sm font-bold text-amber-200">
                          Video is currently processing
                        </h4>
                        <p className="text-xs leading-5 text-white/55">
                          Mux is encoding this lesson video for adaptive streaming. Playback will unlock automatically once processing is complete.
                        </p>
                      </div>
                    </div>
                  ) : lesson.video_status === "errored" ? (
                    <div
                      className="grid aspect-video w-full place-items-center rounded-2xl border border-red-400/20 bg-red-400/5 p-6 text-center"
                      role="alert"
                    >
                      <div className="max-w-md space-y-2">
                        <AlertTriangle className="mx-auto text-red-300" size={28} />
                        <h4 className="text-sm font-bold text-red-200">
                          Video processing failed
                        </h4>
                        <p className="text-xs leading-5 text-white/55">
                          This video encountered an encoding issue and cannot be played right now. Please contact your course instructor.
                        </p>
                      </div>
                    </div>
                  ) : playback ? (
                    <div className="space-y-2.5">
                      <div
                        className="relative overflow-hidden rounded-2xl border border-white/10 bg-black aspect-video w-full shadow-2xl select-none"
                        onContextMenu={(e) => e.preventDefault()}
                      >
                        <MuxPlayer
                          playbackId={playback.playback_id}
                          tokens={playerTokens}
                          metadata={playerMetadata}
                          playbackRates={DEFAULT_PLAYBACK_RATES}
                          preload="auto"
                          streamType="on-demand"
                          startTime={resumeStartTime > 0 ? resumeStartTime : undefined}
                          onLoadedMetadata={(event) => {
                            const media = event.currentTarget as HTMLMediaElement | null;
                            if (media && Number.isFinite(media.duration) && media.duration > 0) {
                              durationRef.current = media.duration;
                              setDuration(media.duration);
                            }
                          }}
                          onPlay={() => {
                            isPlayingRef.current = true;
                            lastTickTimestampRef.current = Date.now();
                          }}
                          onTimeUpdate={(event) => {
                            const media = event.currentTarget as HTMLMediaElement | null;
                            if (!media) return;
                            const now = Date.now();
                            const cur = Number.isFinite(media.currentTime) ? media.currentTime : 0;
                            currentPositionRef.current = cur;

                            if (isPlayingRef.current && lastTickTimestampRef.current !== null) {
                              const elapsedSec = (now - lastTickTimestampRef.current) / 1000;
                              if (elapsedSec > 0 && elapsedSec < 5) {
                                accumulatedWatchSecondsRef.current += elapsedSec;
                              }
                            }
                            lastTickTimestampRef.current = now;

                            // Throttle React state update to once per whole second to prevent buffer reset
                            const curSec = Math.floor(cur);
                            if (curSec !== lastSecondRef.current) {
                              lastSecondRef.current = curSec;
                              setCurrentTime(curSec);
                            }

                            if (now - lastSyncTimestampRef.current >= 15000) {
                              void flushProgress();
                            }
                          }}
                          onPause={() => {
                            isPlayingRef.current = false;
                            lastTickTimestampRef.current = null;
                            void flushProgress({ force: true });
                          }}
                          onEnded={(event) => {
                            isPlayingRef.current = false;
                            lastTickTimestampRef.current = null;
                            void flushProgress({ completed: true, force: true });
                            // Rewind to start so re-watching begins at 0:00 instead of stalling at EOF
                            currentPositionRef.current = 0;
                            setCurrentTime(0);
                            setResumeStartTime(0);
                            lastSecondRef.current = 0;
                            const media = event.currentTarget as HTMLMediaElement | null;
                            if (media) {
                              media.currentTime = 0;
                            }
                          }}
                          onError={() => {
                            setLessonError(
                              "Video stream encountered a network or playback error. Click Retry to request a fresh signed playback token.",
                            );
                          }}
                          style={PLAYER_STYLE}
                        />

                        {/* Dynamic Moving & Forensic Watermark Overlay */}
                        <DynamicWatermark watermark={watermark} />

                        {/* Screen Capture / Focus Pause Shield Overlay */}
                        {isScreenCapturePaused && (
                          <div
                            className="absolute inset-0 z-40 flex flex-col items-center justify-center bg-black/95 p-6 text-center backdrop-blur-md select-none"
                            role="alert"
                          >
                            <div className="max-w-md space-y-3">
                              <span className="mx-auto grid size-12 place-items-center rounded-2xl border border-amber-400/30 bg-amber-400/10 text-amber-300">
                                <ShieldAlert size={24} />
                              </span>
                              <h4 className="text-base font-bold text-white">
                                Playback Paused – Content Protected
                              </h4>
                              <p className="text-xs leading-relaxed text-white/65">
                                Screen capture, mirroring, or window focus change detected. LearnIsphere video streams are protected by Multi-DRM (Widevine and FairPlay). Please return to this window to resume learning.
                              </p>
                              <button
                                type="button"
                                onClick={() => {
                                  setIsScreenCapturePaused(false);
                                }}
                                className="mt-2 inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#787fda] to-[#aa89ed] px-4 py-2 text-xs font-bold text-white shadow-lg transition hover:brightness-110"
                              >
                                <CirclePlay size={14} /> Resume Playback
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[.07] bg-white/[.02] px-3.5 py-2 text-[10px] text-white/60">
                        <div className="flex flex-wrap items-center gap-3">
                          <span>
                            Position: <b className="text-white">{formatTime(currentTime)}</b> /{" "}
                            {formatTime(duration || lesson.video_duration_seconds)}
                          </span>
                          {resumeStartTime > 3 && (
                            <span className="text-[#2bffff]">
                              Resumed from {formatTime(resumeStartTime)}
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setResumeStartTime(0);
                              currentPositionRef.current = 0;
                              setCurrentTime(0);
                              lastSecondRef.current = 0;
                              const playerElem = document.querySelector("mux-player") as (HTMLElement & {
                                currentTime: number;
                                play?: () => void;
                              }) | null;
                              if (playerElem) {
                                playerElem.currentTime = 0;
                                playerElem.play?.();
                              }
                            }}
                            className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-white/[.05] px-2 py-0.5 text-[9px] font-semibold text-white/80 hover:bg-white/10 hover:text-white transition"
                          >
                            <RefreshCw size={10} /> Replay from start
                          </button>
                        </div>
                        <span className="inline-flex items-center gap-1.5 text-emerald-300">
                          <ShieldCheck size={12} /> Multi-DRM (Widevine · FairPlay) & Dynamic Watermark
                        </span>
                      </div>
                    </div>
                  ) : null
                ) : lesson.available && lesson.resource_url ? (
                  <video
                    className="w-full rounded-2xl bg-black aspect-video"
                    controls
                    preload="metadata"
                    src={lesson.resource_url}
                  >
                    Your browser does not support video playback.
                  </video>
                ) : (
                  <div className="grid aspect-video w-full place-items-center rounded-2xl border border-[#aa89ed]/25 bg-gradient-to-br from-[#16151c] via-[#121117] to-[#1d1a27] p-6 text-center shadow-inner">
                    <div className="max-w-md space-y-3">
                      <span className="mx-auto grid size-14 place-items-center rounded-2xl border border-[#aa89ed]/30 bg-[#aa89ed]/15 text-[#c8b0f3]">
                        <CirclePlay size={26} />
                      </span>
                      <span className="inline-block rounded-full border border-[#aa89ed]/30 bg-[#aa89ed]/10 px-3 py-1 text-[10px] font-bold uppercase tracking-widest text-[#c8b0f3]">
                        Lesson content coming soon
                      </span>
                      <h4 className="text-base font-bold text-white">{lesson.title}</h4>
                      <p className="text-xs leading-relaxed text-white/60">
                        The recorded video stream for this lesson is being prepared by the instructor. You can review the structured lecture notes and learning materials below, or mark this lesson complete to continue.
                      </p>
                    </div>
                  </div>
                )
              ) : lesson.type === "quiz" ? (
                <div className="space-y-4 rounded-2xl border border-[#aa89ed]/25 bg-white/[.02] p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="text-[10px] font-bold uppercase tracking-widest text-[#c8b0f3]">
                        Interactive Assessment
                      </span>
                      <h4 className="mt-1 text-base font-bold">{lesson.title}</h4>
                    </div>
                    <span className="rounded-full border border-white/10 bg-white/[.04] px-3 py-1 text-[10px] font-semibold text-white/70">
                      3 Questions · Passing score 66%
                    </span>
                  </div>
                  {[
                    {
                      q: `Which approach best applies the core principles covered in "${lesson.title}"?`,
                      options: [
                        "Applying structured frameworks with measurable outcomes and iterative validation",
                        "Skipping foundational planning and relying only on ad-hoc manual adjustments",
                        "Deferring all verification until after final deployment",
                      ],
                      correct: 0,
                    },
                    {
                      q: "What is the primary benefit of documenting key architectural and workflow decisions during implementation?",
                      options: [
                        "It increases manual overhead without affecting quality",
                        "It ensures repeatability, clear stakeholder alignment, and faster troubleshooting",
                        "It replaces the need for practical testing",
                      ],
                      correct: 1,
                    },
                    {
                      q: "Before progressing to the next module, what should a practitioner verify?",
                      options: [
                        "That core concepts, practical exercises, and quality checks are understood",
                        "Only the module title",
                        "Nothing is required before moving forward",
                      ],
                      correct: 0,
                    },
                  ].map((item, qIdx) => (
                    <div key={qIdx} className="space-y-2 rounded-xl border border-white/10 bg-black/25 p-4">
                      <p className="text-xs font-bold text-white">
                        {qIdx + 1}. {item.q}
                      </p>
                      <div className="space-y-1.5 pt-1">
                        {item.options.map((opt, oIdx) => {
                          const chosen = quizAnswers[qIdx] === oIdx;
                          const isCorrect = item.correct === oIdx;
                          return (
                            <label
                              key={oIdx}
                              className={`flex cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2 text-xs transition ${
                                chosen
                                  ? "border-[#aa89ed]/60 bg-[#aa89ed]/15 text-white"
                                  : "border-white/10 bg-white/[.02] text-white/70 hover:bg-white/[.05]"
                              }`}
                            >
                              <input
                                type="radio"
                                name={`quiz-q-${qIdx}`}
                                checked={chosen}
                                onChange={() => {
                                  setQuizSubmitted(false);
                                  setQuizAnswers((prev) => ({ ...prev, [qIdx]: oIdx }));
                                }}
                              />
                              <span className="flex-1">{opt}</span>
                              {quizSubmitted && chosen && (
                                <span
                                  className={`text-[10px] font-bold ${
                                    isCorrect ? "text-emerald-300" : "text-amber-300"
                                  }`}
                                >
                                  {isCorrect ? "Correct" : "Review"}
                                </span>
                              )}
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setQuizSubmitted(true);
                        void flushProgress({ completed: true, force: true });
                      }}
                      disabled={Object.keys(quizAnswers).length < 3 || savingProgress}
                      className="rounded-xl bg-gradient-to-r from-[#787fda] to-[#aa89ed] px-4 py-2 text-xs font-bold text-white disabled:opacity-40"
                    >
                      Submit Quiz & Complete Lesson
                    </button>
                    {quizSubmitted && (
                      <span className="text-xs font-semibold text-emerald-300">
                        Assessment submitted! Lesson marked complete.
                      </span>
                    )}
                  </div>
                </div>
              ) : lesson.available && lesson.resource_url ? (
                <a
                  className="inline-flex items-center gap-2 rounded-xl border border-[#aa89ed]/35 bg-[#aa89ed]/15 px-4 py-2.5 text-xs font-bold text-[#c8b0f3]"
                  href={lesson.resource_url}
                  target="_blank"
                  rel="noreferrer"
                >
                  Open lesson resource <ExternalLink size={13} />
                </a>
              ) : null}

              {/* Lesson Study Guide / Lecture Notes */}
              {lesson.content && (
                <div className="space-y-2 rounded-2xl border border-white/10 bg-white/[.025] p-4 sm:p-5">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold uppercase tracking-widest text-[#c8b0f3]">
                      {lesson.type === "reading" ? "Structured Study Guide" : "Lecture Notes & Key Takeaways"}
                    </span>
                    {lesson.duration && (
                      <span className="text-[10px] text-white/45">{lesson.duration}</span>
                    )}
                  </div>
                  <div className="whitespace-pre-line text-xs leading-6 text-white/80">
                    {lesson.content}
                  </div>
                </div>
              )}

              {/* Private AWS S3 Learning Documents & PDFs */}
              {allLessonDocs.length > 0 && (
                <div className="space-y-2.5 border-t border-white/[.08] pt-4">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold">
                      Lesson & Course PDFs / Learning Materials
                    </h4>
                    <span className="text-[10px] text-white/40">Private AWS S3</span>
                  </div>
                  {pdfError && (
                    <p className="rounded-lg border border-red-400/20 bg-red-400/5 p-2 text-[10px] text-red-200" role="alert">
                      {pdfError}
                    </p>
                  )}
                  <div className="grid gap-2 sm:grid-cols-2">
                    {allLessonDocs.map((doc) => (
                      <div
                        key={doc.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[.02] p-3"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <FileText size={16} className="shrink-0 text-[#2bffff]" />
                          <div className="min-w-0">
                            <p className="truncate text-xs font-bold">{doc.title || doc.filename}</p>
                            <p className="text-[9px] text-white/40">{formatBytes(doc.file_size)}</p>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void openS3Document(doc, false)}
                            className="inline-flex items-center gap-1 rounded-lg bg-[#2bffff]/15 px-2.5 py-1.5 text-[10px] font-bold text-[#2bffff]"
                          >
                            <Eye size={11} /> View
                          </button>
                          {lesson.download_allowed && (
                            <button
                              type="button"
                              onClick={() => void openS3Document(doc, true)}
                              className="inline-flex items-center gap-1 rounded-lg border border-white/15 px-2.5 py-1.5 text-[10px] font-bold text-white/75"
                            >
                              <Download size={11} />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Protected Private S3 Document Viewer */}
              {activePdf && (
                <div
                  className="space-y-3 rounded-2xl border border-[#2bffff]/25 bg-black/40 p-4 select-none relative"
                  onContextMenu={(e) => e.preventDefault()}
                >
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[.08] pb-3">
                    <div className="flex items-center gap-2.5">
                      <span className="grid size-9 place-items-center rounded-xl bg-[#2bffff]/10 text-[#2bffff]">
                        <ShieldCheck size={18} />
                      </span>
                      <div>
                        <p className="text-xs font-bold text-white">{activePdf.doc.title || activePdf.doc.filename}</p>
                        <p className="text-[10px] text-white/45">
                          Protected S3 Document Viewer · Session expires{" "}
                          {new Date(activePdf.expiresAt * 1000).toLocaleTimeString()}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {lesson.download_allowed ? (
                        <button
                          type="button"
                          onClick={() => void openS3Document(activePdf.doc, true)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-400/30 bg-emerald-400/10 px-3 py-1.5 text-xs font-bold text-emerald-300 transition hover:bg-emerald-400/20"
                        >
                          <Download size={13} /> Authorized Download
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[.04] px-3 py-1.5 text-[11px] text-white/50">
                          <Lock size={12} /> Downloads Restricted
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => setActivePdf(null)}
                        className="rounded-lg border border-white/10 p-1.5 text-white/60 hover:text-white"
                        aria-label="Close document viewer"
                      >
                        <X size={15} />
                      </button>
                    </div>
                  </div>

                  {/* PDF embed with diagonal forensic watermarking overlay */}
                  <div className="relative h-[560px] w-full overflow-hidden rounded-xl border border-white/10 bg-white">
                    <div
                      className="pointer-events-none absolute inset-0 z-20 flex flex-wrap items-center justify-around overflow-hidden select-none opacity-[0.07] rotate-[-28deg] scale-125"
                      aria-hidden="true"
                    >
                      {Array.from({ length: 24 }).map((_, i) => (
                        <div key={i} className="m-6 text-center text-xs font-mono font-bold tracking-widest text-black whitespace-nowrap">
                          CONFIDENTIAL · {activePdf.watermark?.student_email || watermark?.student_email || "STUDENT ENROLMENT"} · ID #{activePdf.watermark?.student_id || watermark?.student_id || "VERIFIED"} · DO NOT REDISTRIBUTE
                        </div>
                      ))}
                    </div>
                    <iframe
                      title={activePdf.doc.title || activePdf.doc.filename}
                      src={`${activePdf.url}#toolbar=0&navpanes=0&scrollbar=1`}
                      className="h-full w-full border-0"
                    />
                  </div>
                </div>
              )}

              {/* Lesson Navigation & Completion Controls */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[.08] pt-4">
                <button
                  type="button"
                  disabled={!previousLesson || !selected}
                  onClick={() => previousLesson && selected && void openLesson(selected, previousLesson)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 px-3.5 py-2 text-xs font-bold text-white/75 hover:bg-white/5 disabled:opacity-35"
                >
                  <ChevronLeft size={14} /> Previous Lesson
                </button>
                <div className="flex flex-wrap items-center gap-2">
                  {!lesson.progress?.completed && (
                    <button
                      type="button"
                      disabled={savingProgress}
                      onClick={() => void flushProgress({ completed: true, force: true })}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#2bffff]/30 bg-[#2bffff]/10 px-3.5 py-2 text-xs font-bold text-[#2bffff] disabled:opacity-40"
                    >
                      <CheckCircle2 size={14} /> Mark Complete
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={!nextLesson || !selected}
                    onClick={() => nextLesson && selected && void openLesson(selected, nextLesson)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#2bffff] px-4 py-2 text-xs font-bold text-black disabled:opacity-35"
                  >
                    Next Lesson <ChevronRight size={14} />
                  </button>
                </div>
              </div>
            </>
          ) : (
            <p className="text-xs leading-5 text-white/45">
              Select a lesson to check access. The server verifies your active enrolment before returning any signed playback token or protected resource.
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
