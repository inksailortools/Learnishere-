"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ConnectionQuality,
  ConnectionState,
  Room,
  RoomEvent,
  Track,
  type LocalTrack,
  type Participant,
  type RemoteParticipant,
  type RemoteTrack,
  type RemoteTrackPublication,
} from "livekit-client";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUpRight,
  Clock,
  Info,
  LayoutGrid,
  Maximize2,
  MessageSquare,
  Mic,
  MicOff,
  Minimize2,
  MonitorUp,
  PanelRightClose,
  PanelRightOpen,
  PhoneOff,
  Radio,
  Send,
  Smile,
  Square,
  Users,
  Video,
  VideoOff,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";

export interface LiveSessionRecord {
  id: number;
  live_class_id: number;
  title: string;
  description: string;
  category: string;
  course: { id: number; slug: string; title: string };
  instructor: { id: number; name: string; initials: string; role: string };
  scheduled_start: string;
  scheduled_end: string;
  actual_start: string | null;
  actual_end: string | null;
  duration_minutes: number;
  timezone: string;
  status: "scheduled" | "live" | "completed" | "cancelled" | "rescheduled" | "failed";
  status_label?: string;
  cancellation_reason: string;
  ended_by?: string;
  end_reason?: string;
  recording_enabled: boolean;
  recording_status: "none" | "pending" | "processing" | "available" | "unavailable" | "failed";
  recording_id: number | null;
  max_participants: number;
  participants_count: number;
  connected_count: number;
  enrolled_count: number;
  join_window_minutes: number;
  permissions: {
    allow_student_camera: boolean;
    allow_student_microphone: boolean;
    allow_student_chat: boolean;
    allow_screen_sharing: boolean;
  };
  attendance_threshold_pct: number;
  min_attendance_minutes: number;
  livekit_configured: boolean;
  my_attendance?: {
    status: "present" | "late" | "partial" | "absent";
    percentage: number;
    eligible: boolean;
    verified_seconds: number;
    joined_at: string | null;
    left_at: string | null;
    join_count: number;
  };
  my_reminders?: string[];
  provider_room_id?: string;
}

export interface LiveConnectionBundle {
  provider: "livekit";
  url: string;
  room_name: string;
  token: string;
  expires_at: number;
  identity: string;
  permissions: {
    is_instructor: boolean;
    can_publish: boolean;
    can_publish_data: boolean;
    sources: string[];
  };
}

export async function getCsrfToken(): Promise<string> {
  if (typeof document !== "undefined") {
    const match = document.cookie.match(/(?:^|;\s*)csrftoken=([^;]+)/);
    if (match) return decodeURIComponent(match[1]);
  }
  const res = await fetch("/api/auth/csrf/", { credentials: "same-origin" });
  const data = (await res.json().catch(() => ({}))) as { csrfToken?: string };
  return data.csrfToken || "";
}

export async function liveApi<T>(path: string, init?: RequestInit): Promise<T> {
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

type ChatMessage = {
  id: string;
  sender: string;
  isInstructor?: boolean;
  text: string;
  time: string;
  isSelf: boolean;
};

type RemoteTile = {
  identity: string;
  name: string;
  isInstructor: boolean;
  isMicEnabled: boolean;
  isCamEnabled: boolean;
  isSpeaking: boolean;
  quality: ConnectionQuality;
  videoTrack: RemoteTrack | null;
  screenTrack: RemoteTrack | null;
  audioTrack: RemoteTrack | null;
};

type SidebarTab = "Chat" | "Participants" | "Session Info";
type SelfViewCorner = "br" | "bl" | "tr" | "tl";
type SelfViewSize = "sm" | "md" | "lg";

const QUICK_EMOJIS = ["👍", "👏", "🎉", "❤️", "😂", "🤔", "💡", "✅"];

function initialsFromName(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() || "")
      .join("") || "U"
  );
}

function formatDuration(totalSeconds: number): string {
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

function QualityBadge({ quality }: { quality: ConnectionQuality }) {
  const color =
    quality === ConnectionQuality.Excellent
      ? "text-emerald-400"
      : quality === ConnectionQuality.Good
      ? "text-[#2bffff]"
      : quality === ConnectionQuality.Poor
      ? "text-amber-400"
      : "text-rose-400";
  const label =
    quality === ConnectionQuality.Excellent
      ? "Excellent connection"
      : quality === ConnectionQuality.Good
      ? "Good connection"
      : quality === ConnectionQuality.Poor
      ? "Poor connection"
      : "Connection lost";
  return (
    <span title={label} className={`inline-flex items-center ${color}`}>
      {quality === ConnectionQuality.Lost ? <WifiOff size={12} /> : <Wifi size={12} />}
    </span>
  );
}

function TrackVideo({
  track,
  muted = false,
  className = "",
}: {
  track: RemoteTrack | LocalTrack | null;
  muted?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !track) return;
    track.attach(el);
    return () => {
      track.detach(el);
    };
  }, [track]);
  if (!track) return null;
  return <video ref={ref} autoPlay playsInline muted={muted} className={className} />;
}

function TrackAudio({ track }: { track: RemoteTrack | null }) {
  const ref = useRef<HTMLAudioElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !track) return;
    track.attach(el);
    return () => {
      track.detach(el);
    };
  }, [track]);
  if (!track) return null;
  return <audio ref={ref} autoPlay />;
}

export interface ClassEndedEvent {
  event_type: "CLASS_ENDED" | "CLASS_CANCELLED";
  session_id: number;
  course_id: number;
  class_title: string;
  ended_by: string;
  end_reason: string;
  actual_start?: string | null;
  actual_end?: string | null;
}

export function LiveKitClassroom({
  session,
  connection,
  initialMicOn,
  initialCamOn,
  onLeave,
  onEndSession,
  onSessionEnded,
}: {
  session: LiveSessionRecord;
  connection: LiveConnectionBundle;
  initialMicOn: boolean;
  initialCamOn: boolean;
  onLeave: () => void;
  onEndSession?: () => void;
  onSessionEnded?: (event: ClassEndedEvent) => void;
}) {
  const roomRef = useRef<Room | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoContainerRef = useRef<HTMLDivElement | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const isAtBottomRef = useRef(true);
  const endedNotifiedRef = useRef(false);
  const intentionalLeaveRef = useRef(false);
  const onSessionEndedRef = useRef(onSessionEnded);
  onSessionEndedRef.current = onSessionEnded;

  const [connState, setConnState] = useState<string>("connecting");
  const [connError, setConnError] = useState("");
  const [micOn, setMicOn] = useState(initialMicOn && connection.permissions.sources.includes("microphone"));
  const [camOn, setCamOn] = useState(initialCamOn && connection.permissions.sources.includes("camera"));
  const [screenOn, setScreenOn] = useState(false);
  const [localVideoTrack, setLocalVideoTrack] = useState<LocalTrack | null>(null);
  const [localScreenTrack, setLocalScreenTrack] = useState<LocalTrack | null>(null);
  const [localSpeaking, setLocalSpeaking] = useState(false);
  const [localQuality, setLocalQuality] = useState<ConnectionQuality>(ConnectionQuality.Excellent);
  const [remoteTiles, setRemoteTiles] = useState<RemoteTile[]>([]);

  const [viewMode, setViewMode] = useState<"speaker" | "gallery">("speaker");
  const [selfCorner, setSelfCorner] = useState<SelfViewCorner>("br");
  const [selfSize, setSelfSize] = useState<SelfViewSize>("md");
  const [showSelfView, setShowSelfView] = useState(true);

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [sidebarWide, setSidebarWide] = useState(false);
  const [panel, setPanel] = useState<SidebarTab>("Chat");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [hasNewBelow, setHasNewBelow] = useState(false);
  const [chatText, setChatText] = useState("");
  const [sendingChat, setSendingChat] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);

  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);
  const [fullscreenScope, setFullscreenScope] = useState<"none" | "classroom" | "video">("none");
  const [isPseudoFullscreen, setIsPseudoFullscreen] = useState(false);
  const [fullscreenNotice, setFullscreenNotice] = useState("");
  const [confirmEndOpen, setConfirmEndOpen] = useState(false);
  const [endingSession, setEndingSession] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  const isFullscreen = isNativeFullscreen || isPseudoFullscreen;

  const emitSessionEnded = useCallback(
    (payload: Partial<ClassEndedEvent>) => {
      if (endedNotifiedRef.current) return;
      endedNotifiedRef.current = true;
      try {
        roomRef.current?.disconnect();
      } catch {
        // ignore disconnect errors
      }
      onSessionEndedRef.current?.({
        event_type: payload.event_type || "CLASS_ENDED",
        session_id: payload.session_id || session.id,
        course_id: payload.course_id || session.course.id,
        class_title: payload.class_title || session.title,
        ended_by: payload.ended_by || "scheduler",
        end_reason: payload.end_reason || "This live class has ended.",
        actual_start: payload.actual_start ?? session.actual_start ?? session.scheduled_start,
        actual_end: payload.actual_end ?? new Date().toISOString(),
      });
    },
    [session.actual_start, session.course.id, session.id, session.scheduled_start, session.title]
  );

  const checkBackendSessionStatus = useCallback(async () => {
    if (endedNotifiedRef.current) return;
    try {
      const res = await liveApi<{ session?: LiveSessionRecord }>(
        `live-classes/sessions/${session.id}/details/`
      );
      const latest = res.session;
      if (!latest) return;
      if (latest.status === "completed" || latest.status === "cancelled" || latest.status === "failed") {
        emitSessionEnded({
          event_type: latest.status === "cancelled" ? "CLASS_CANCELLED" : "CLASS_ENDED",
          session_id: latest.id,
          course_id: latest.course.id,
          class_title: latest.title,
          ended_by: latest.ended_by || (latest.status === "cancelled" ? "administrator" : "scheduler"),
          end_reason:
            latest.end_reason ||
            latest.cancellation_reason ||
            (latest.status === "cancelled"
              ? "This live class has been cancelled."
              : "This live class has ended."),
          actual_start: latest.actual_start || latest.scheduled_start,
          actual_end: latest.actual_end || new Date().toISOString(),
        });
      }
    } catch {
      // Non-students (instructors) or transient network errors may return 404/network error; ignore safely
    }
  }, [emitSessionEnded, session.id]);

  const syncRemotes = useCallback((room: Room) => {
    const tiles: RemoteTile[] = [];
    room.remoteParticipants.forEach((p: RemoteParticipant) => {
      let videoTrack: RemoteTrack | null = null;
      let screenTrack: RemoteTrack | null = null;
      let audioTrack: RemoteTrack | null = null;
      p.trackPublications.forEach((pub: RemoteTrackPublication) => {
        if (!pub.track || pub.isMuted) return;
        if (pub.source === Track.Source.ScreenShare) screenTrack = pub.track;
        else if (pub.kind === Track.Kind.Video) videoTrack = pub.track;
        else if (pub.kind === Track.Kind.Audio) audioTrack = pub.track;
      });
      let isInst = false;
      try {
        const meta = JSON.parse(p.metadata || "{}");
        isInst = meta.role === "super_admin" || meta.role === "instructor";
      } catch {
        isInst = p.identity.startsWith("instructor-");
      }
      tiles.push({
        identity: p.identity,
        name: p.name || p.identity,
        isInstructor: isInst,
        isMicEnabled: p.isMicrophoneEnabled,
        isCamEnabled: Boolean(videoTrack),
        isSpeaking: p.isSpeaking,
        quality: p.connectionQuality,
        videoTrack,
        screenTrack,
        audioTrack,
      });
    });
    setRemoteTiles(tiles);
  }, []);

  useEffect(() => {
    const startMs = session.actual_start ? Date.parse(session.actual_start) : Date.now();
    const update = () => {
      const diff = Math.max(0, Math.floor((Date.now() - (Number.isNaN(startMs) ? Date.now() : startMs)) / 1000));
      setElapsedSeconds(diff);
    };
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [session.actual_start]);

  useEffect(() => {
    const onFsChange = () => {
      const doc = document as Document & {
        webkitFullscreenElement?: Element | null;
        msFullscreenElement?: Element | null;
      };
      const fsEl = document.fullscreenElement || doc.webkitFullscreenElement || doc.msFullscreenElement;
      const active = Boolean(fsEl);
      setIsNativeFullscreen(active);
      if (!active) {
        setFullscreenScope("none");
      } else {
        setIsPseudoFullscreen(false);
        setFullscreenScope(fsEl === videoContainerRef.current ? "video" : "classroom");
      }
    };
    document.addEventListener("fullscreenchange", onFsChange);
    document.addEventListener("webkitfullscreenchange", onFsChange);
    document.addEventListener("MSFullscreenChange", onFsChange);
    return () => {
      document.removeEventListener("fullscreenchange", onFsChange);
      document.removeEventListener("webkitfullscreenchange", onFsChange);
      document.removeEventListener("MSFullscreenChange", onFsChange);
    };
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => {
      void checkBackendSessionStatus();
    }, 10000);
    return () => window.clearInterval(id);
  }, [checkBackendSessionStatus]);

  useEffect(() => {
    if (!isPseudoFullscreen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsPseudoFullscreen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isPseudoFullscreen]);

  useEffect(() => {
    if (!fullscreenNotice) return;
    const id = window.setTimeout(() => setFullscreenNotice(""), 4500);
    return () => window.clearTimeout(id);
  }, [fullscreenNotice]);

  useEffect(() => {
    if (typeof window !== "undefined" && window.innerWidth < 1024) {
      setSidebarOpen(false);
    }
  }, []);

  useEffect(() => {
    const room = new Room({ adaptiveStream: true, dynacast: true });
    roomRef.current = room;
    let mounted = true;

    const refreshLocalTracks = () => {
      const camPub = room.localParticipant.getTrackPublication(Track.Source.Camera);
      const scrPub = room.localParticipant.getTrackPublication(Track.Source.ScreenShare);
      setLocalVideoTrack(camPub?.track ?? null);
      setLocalScreenTrack(scrPub?.track ?? null);
      setScreenOn(Boolean(scrPub?.track));
    };

    room
      .on(RoomEvent.ConnectionStateChanged, (state: ConnectionState) => {
        if (!mounted) return;
        if (state === ConnectionState.Connected) setConnState("connected");
        else if (state === ConnectionState.Reconnecting) setConnState("reconnecting");
        else if (state === ConnectionState.Disconnected) {
          setConnState("disconnected");
          if (!intentionalLeaveRef.current) {
            void checkBackendSessionStatus();
          }
        } else setConnState("connecting");
      })
      .on(RoomEvent.Disconnected, () => {
        if (!mounted || intentionalLeaveRef.current) return;
        void checkBackendSessionStatus();
      })
      .on(RoomEvent.ParticipantConnected, () => syncRemotes(room))
      .on(RoomEvent.ParticipantDisconnected, () => syncRemotes(room))
      .on(RoomEvent.TrackSubscribed, () => syncRemotes(room))
      .on(RoomEvent.TrackUnsubscribed, () => syncRemotes(room))
      .on(RoomEvent.TrackMuted, () => syncRemotes(room))
      .on(RoomEvent.TrackUnmuted, () => syncRemotes(room))
      .on(RoomEvent.ActiveSpeakersChanged, (speakers) => {
        if (!mounted) return;
        setLocalSpeaking(speakers.some((s) => s.identity === room.localParticipant.identity));
        syncRemotes(room);
      })
      .on(RoomEvent.ConnectionQualityChanged, (quality, participant) => {
        if (!mounted) return;
        if (participant.identity === room.localParticipant.identity) {
          setLocalQuality(quality);
        } else {
          syncRemotes(room);
        }
      })
      .on(RoomEvent.LocalTrackPublished, refreshLocalTracks)
      .on(RoomEvent.LocalTrackUnpublished, refreshLocalTracks)
      .on(RoomEvent.DataReceived, (payload: Uint8Array, participant?: Participant) => {
        try {
          const msg = JSON.parse(new TextDecoder().decode(payload)) as {
            type?: string;
            event_type?: "CLASS_ENDED" | "CLASS_CANCELLED";
            session_id?: number;
            course_id?: number;
            class_title?: string;
            ended_by?: string;
            end_reason?: string;
            actual_end?: string | null;
            text?: string;
            sender?: string;
            isInstructor?: boolean;
          };
          if (msg.type === "CLASS_ENDED" || msg.event_type === "CLASS_ENDED") {
            emitSessionEnded({
              event_type: "CLASS_ENDED",
              session_id: msg.session_id || session.id,
              course_id: msg.course_id || session.course.id,
              class_title: msg.class_title || session.title,
              ended_by: msg.ended_by || "instructor",
              end_reason: msg.end_reason || "Your instructor has ended this live class.",
              actual_end: msg.actual_end || new Date().toISOString(),
            });
            return;
          }
          if (!msg.text) return;
          setMessages((prev) => [
            ...prev,
            {
              id: `${Date.now()}-${Math.random()}`,
              sender: msg.sender || participant?.name || participant?.identity || "Participant",
              isInstructor: Boolean(msg.isInstructor),
              text: msg.text!,
              time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
              isSelf: false,
            },
          ]);
          setUnreadCount((c) => c + 1);
          if (!isAtBottomRef.current) setHasNewBelow(true);
        } catch {
          // ignore malformed data packets
        }
      });

    (async () => {
      try {
        await room.connect(connection.url, connection.token);
        if (!mounted) return;
        setConnState("connected");
        if (micOn) {
          await room.localParticipant.setMicrophoneEnabled(true).catch(() => setMicOn(false));
        }
        if (camOn) {
          await room.localParticipant.setCameraEnabled(true).catch(() => setCamOn(false));
        }
        refreshLocalTracks();
        syncRemotes(room);
      } catch (err: unknown) {
        if (!mounted) return;
        setConnState("failed");
        setConnError(err instanceof Error ? err.message : "Could not connect to the LiveKit room.");
      }
    })();

    return () => {
      mounted = false;
      room.disconnect();
    };
  }, [connection.url, connection.token, syncRemotes]);

  useEffect(() => {
    if (sidebarOpen && panel === "Chat") {
      setUnreadCount(0);
    }
  }, [sidebarOpen, panel, messages.length]);

  useEffect(() => {
    if (!sidebarOpen || panel !== "Chat") return;
    const el = chatScrollRef.current;
    if (!el) return;
    if (isAtBottomRef.current) {
      el.scrollTop = el.scrollHeight;
      setHasNewBelow(false);
    }
  }, [messages, sidebarOpen, panel]);

  const handleChatScroll = () => {
    const el = chatScrollRef.current;
    if (!el) return;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
    isAtBottomRef.current = atBottom;
    if (atBottom) setHasNewBelow(false);
  };

  const scrollToLatest = () => {
    const el = chatScrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    isAtBottomRef.current = true;
    setHasNewBelow(false);
  };

  const toggleMic = async () => {
    if (!roomRef.current || !connection.permissions.sources.includes("microphone")) return;
    const next = !micOn;
    await roomRef.current.localParticipant.setMicrophoneEnabled(next).catch(() => {});
    setMicOn(next);
  };

  const toggleCam = async () => {
    if (!roomRef.current || !connection.permissions.sources.includes("camera")) return;
    const next = !camOn;
    await roomRef.current.localParticipant.setCameraEnabled(next).catch(() => {});
    const camPub = roomRef.current.localParticipant.getTrackPublication(Track.Source.Camera);
    setLocalVideoTrack(camPub?.track ?? null);
    setCamOn(next);
  };

  const toggleScreenShare = async () => {
    if (!roomRef.current || !connection.permissions.sources.includes("screen_share")) return;
    const next = !screenOn;
    await roomRef.current.localParticipant.setScreenShareEnabled(next).catch(() => {});
    const scrPub = roomRef.current.localParticipant.getTrackPublication(Track.Source.ScreenShare);
    setLocalScreenTrack(scrPub?.track ?? null);
    setScreenOn(Boolean(scrPub?.track) || next);
  };

  const sendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!roomRef.current || !chatText.trim() || !connection.permissions.can_publish_data || sendingChat) return;
    setSendingChat(true);
    try {
      const text = chatText.trim();
      const payload = new TextEncoder().encode(
        JSON.stringify({
          text,
          sender: roomRef.current.localParticipant.name || (connection.permissions.is_instructor ? session.instructor.name : "Student"),
          isInstructor: connection.permissions.is_instructor,
        })
      );
      await roomRef.current.localParticipant.publishData(payload, { reliable: true });
      isAtBottomRef.current = true;
      setMessages((prev) => [
        ...prev,
        {
          id: `${Date.now()}-${Math.random()}`,
          sender: "You",
          isInstructor: connection.permissions.is_instructor,
          text,
          time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          isSelf: true,
        },
      ]);
      setChatText("");
      setEmojiOpen(false);
    } finally {
      setSendingChat(false);
    }
  };

  const toggleFullscreen = async (target: "classroom" | "video" = "classroom") => {
    const targetNode = target === "video" ? videoContainerRef.current : containerRef.current;
    const el = targetNode as (HTMLDivElement & {
      webkitRequestFullscreen?: () => Promise<void>;
      msRequestFullscreen?: () => Promise<void>;
    }) | null;
    if (!el) return;

    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void>;
      msExitFullscreen?: () => Promise<void>;
    };

    try {
      const currentFsEl = document.fullscreenElement || doc.webkitFullscreenElement;
      if (currentFsEl) {
        if (document.exitFullscreen) await document.exitFullscreen();
        else if (doc.webkitExitFullscreen) await doc.webkitExitFullscreen();
        else if (doc.msExitFullscreen) await doc.msExitFullscreen();
        if (currentFsEl === targetNode) {
          setIsPseudoFullscreen(false);
          setFullscreenScope("none");
          return;
        }
      }

      if (isPseudoFullscreen) {
        setIsPseudoFullscreen(false);
        setFullscreenScope("none");
        return;
      }

      setFullscreenScope(target);
      if (el.requestFullscreen) {
        await el.requestFullscreen();
      } else if (el.webkitRequestFullscreen) {
        await el.webkitRequestFullscreen();
      } else if (el.msRequestFullscreen) {
        await el.msRequestFullscreen();
      } else {
        setIsPseudoFullscreen(true);
      }
    } catch {
      setIsPseudoFullscreen((prev) => !prev);
      setFullscreenScope((prev) => (prev === "none" ? target : "none"));
      setFullscreenNotice("Expanded to full viewport (browser native fullscreen unavailable).");
    }
  };

  const handleConfirmEndSession = async () => {
    if (endingSession) return;
    setEndingSession(true);
    try {
      if (roomRef.current && roomRef.current.state === ConnectionState.Connected) {
        const packet = new TextEncoder().encode(
          JSON.stringify({
            type: "CLASS_ENDED",
            event_type: "CLASS_ENDED",
            session_id: session.id,
            course_id: session.course.id,
            class_title: session.title,
            ended_by: "instructor",
            end_reason: "Your instructor has ended this live class.",
            actual_end: new Date().toISOString(),
          })
        );
        await roomRef.current.localParticipant.publishData(packet, { reliable: true }).catch(() => {});
      }
      setConfirmEndOpen(false);
      onEndSession?.();
    } finally {
      setEndingSession(false);
    }
  };

  const openSidebarTab = (target: SidebarTab) => {
    if (sidebarOpen && panel === target) {
      setSidebarOpen(false);
    } else {
      setPanel(target);
      setSidebarOpen(true);
      if (target === "Chat") setUnreadCount(0);
    }
  };

  const screenTile = useMemo(() => remoteTiles.find((t) => t.screenTrack) || null, [remoteTiles]);
  const instructorTile = useMemo(() => remoteTiles.find((t) => t.isInstructor) || null, [remoteTiles]);
  const activeSpeakerTile = useMemo(() => remoteTiles.find((t) => t.isSpeaking && t.videoTrack) || null, [remoteTiles]);
  const primaryTile = screenTile || activeSpeakerTile || instructorTile || remoteTiles[0] || null;

  const stripTiles = useMemo(() => {
    if (!primaryTile) return [];
    if (screenTile) return remoteTiles;
    return remoteTiles.filter((t) => t.identity !== primaryTile.identity);
  }, [primaryTile, screenTile, remoteTiles]);

  const selfCornerClass =
    selfCorner === "br"
      ? "bottom-20 right-3 sm:right-4"
      : selfCorner === "bl"
      ? "bottom-20 left-3 sm:left-4"
      : selfCorner === "tr"
      ? "top-14 right-3 sm:right-4"
      : "top-14 left-3 sm:left-4";

  const selfSizeClass =
    selfSize === "sm"
      ? "h-20 w-28 sm:h-24 sm:w-36"
      : selfSize === "lg"
      ? "h-32 w-48 sm:h-40 sm:w-64"
      : "h-24 w-36 sm:h-32 sm:w-48";

  const cycleSelfCorner = () => {
    const order: SelfViewCorner[] = ["br", "bl", "tl", "tr"];
    setSelfCorner(order[(order.indexOf(selfCorner) + 1) % order.length]);
  };

  const cycleSelfSize = () => {
    const order: SelfViewSize[] = ["sm", "md", "lg"];
    setSelfSize(order[(order.indexOf(selfSize) + 1) % order.length]);
  };

  const localName = roomRef.current?.localParticipant.name || (connection.permissions.is_instructor ? session.instructor.name : "You");
  const totalParticipants = remoteTiles.length + 1;

  return (
    <div
      ref={containerRef}
      className={
        isFullscreen
          ? `${isPseudoFullscreen ? "fixed inset-0 z-[100]" : "h-screen w-screen"} flex flex-col overflow-hidden bg-[#020707] p-2 sm:p-3.5 text-white`
          : "flex flex-col gap-3 text-white"
      }
    >
      {/* Top Classroom Header */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-white/10 bg-[#051214] px-3.5 py-2.5 sm:px-4">
        <div className="flex min-w-0 items-center gap-3">
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-rose-500/30 bg-rose-500/15 px-2.5 py-1 text-[10px] font-bold tracking-wide text-rose-300">
            <Radio size={11} className="animate-pulse" />
            {connState === "connected" ? "LIVE" : connState.toUpperCase()}
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-bold text-white">{session.title}</p>
            <p className="truncate text-[11px] text-white/50">
              {session.course.title} · {session.instructor.name}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[.04] px-2.5 py-1 text-[11px] font-medium text-white/75">
            <Clock size={12} className="text-[#2bffff]" />
            {formatDuration(elapsedSeconds)}
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[.04] px-2.5 py-1 text-[11px] font-medium text-white/75">
            <QualityBadge quality={localQuality} />
            <span className="hidden md:inline">{totalParticipants} in room</span>
            <span className="md:hidden">{totalParticipants}</span>
          </span>
          <button
            type="button"
            onClick={() => setViewMode((v) => (v === "speaker" ? "gallery" : "speaker"))}
            title={viewMode === "speaker" ? "Switch to Gallery View" : "Switch to Speaker View"}
            aria-label={viewMode === "speaker" ? "Switch to Gallery View" : "Switch to Speaker View"}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-semibold transition ${
              viewMode === "gallery"
                ? "border-[#2bffff]/40 bg-[#2bffff]/15 text-[#2bffff]"
                : "border-white/10 bg-white/[.04] text-white/75 hover:text-white"
            }`}
          >
            {viewMode === "speaker" ? <LayoutGrid size={14} /> : <Square size={14} />}
            <span className="hidden sm:inline">{viewMode === "speaker" ? "Gallery" : "Speaker"}</span>
          </button>
          <button
            type="button"
            onClick={() => setSidebarOpen((v) => !v)}
            title={sidebarOpen ? "Hide sidebar" : "Show sidebar"}
            aria-label={sidebarOpen ? "Hide sidebar" : "Show sidebar"}
            className="hidden lg:inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[.04] px-2.5 py-1.5 text-[11px] font-semibold text-white/75 hover:text-white"
          >
            {sidebarOpen ? <PanelRightClose size={14} /> : <PanelRightOpen size={14} />}
          </button>
          <button
            type="button"
            onClick={() => void toggleFullscreen("classroom")}
            title={isFullscreen ? "Exit classroom fullscreen (Esc)" : "Classroom fullscreen"}
            aria-label={isFullscreen ? "Exit classroom fullscreen" : "Classroom fullscreen"}
            className="grid size-8 place-items-center rounded-xl border border-white/15 bg-white/[.04] text-white/80 hover:border-[#2bffff]/40 hover:text-[#2bffff]"
          >
            {isFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
          </button>
        </div>
      </div>

      {fullscreenNotice && (
        <div className="flex items-center justify-between rounded-xl border border-[#2bffff]/25 bg-[#061c1e] px-3.5 py-2 text-xs text-[#2bffff]">
          <span>{fullscreenNotice}</span>
          <button type="button" onClick={() => setFullscreenNotice("")} aria-label="Dismiss notice">
            <X size={14} />
          </button>
        </div>
      )}

      {connError && (
        <div className="flex items-center justify-between rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
          <span>{connError}</span>
          <button
            type="button"
            onClick={onLeave}
            className="rounded-lg bg-rose-500/25 px-3 py-1.5 font-bold text-white hover:bg-rose-500/40"
          >
            Exit Room
          </button>
        </div>
      )}

      {/* Main Classroom Workspace */}
      <div
        className={`relative grid min-h-0 flex-1 gap-3 ${
          sidebarOpen
            ? sidebarWide
              ? "lg:grid-cols-[1fr_400px]"
              : "lg:grid-cols-[1fr_340px]"
            : "grid-cols-1"
        }`}
      >
        {/* Video Stage */}
        <div
          ref={videoContainerRef}
          className={`relative flex min-h-0 flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#030b0d] ${
            isFullscreen ? "h-full" : "min-h-[420px] sm:min-h-[520px] lg:h-[calc(100vh-215px)]"
          }`}
        >
          {/* Reconnecting / Connecting Banner */}
          {connState === "reconnecting" && (
            <div className="absolute left-1/2 top-3 z-30 -translate-x-1/2 rounded-full border border-amber-400/40 bg-amber-500/20 px-4 py-1.5 text-xs font-semibold text-amber-200 backdrop-blur-md">
              Reconnecting to classroom...
            </div>
          )}

          {/* Top-right Video Overlay Controls (Fullscreen + Screen share pill) */}
          <div className="pointer-events-none absolute left-3 right-3 top-3 z-20 flex items-center justify-between">
            <div className="flex items-center gap-2">
              {(screenTile || localScreenTrack) && (
                <span className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full border border-[#2bffff]/40 bg-[#051a1c]/85 px-3 py-1 text-[11px] font-semibold text-[#2bffff] backdrop-blur-md">
                  <MonitorUp size={13} />
                  {screenTile ? `${screenTile.name} is sharing screen` : "You are sharing screen"}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => void toggleFullscreen("video")}
              title={fullscreenScope === "video" ? "Exit video fullscreen" : "Video fullscreen"}
              aria-label={fullscreenScope === "video" ? "Exit video fullscreen" : "Video fullscreen"}
              className="pointer-events-auto inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-black/55 px-2.5 py-1.5 text-xs font-semibold text-white/90 backdrop-blur-md transition hover:border-[#2bffff]/50 hover:text-[#2bffff]"
            >
              {fullscreenScope === "video" ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
              <span className="hidden sm:inline">{fullscreenScope === "video" ? "Exit Video FS" : "Video Fullscreen"}</span>
            </button>
          </div>

          {/* Video Content Area */}
          {viewMode === "gallery" ? (
            <div className="grid flex-1 auto-rows-fr gap-2.5 overflow-y-auto p-3 pb-24 sm:grid-cols-2 xl:grid-cols-3">
              {/* Local Participant Tile */}
              <div
                className={`relative flex min-h-[180px] items-center justify-center overflow-hidden rounded-xl border bg-[#061315] ${
                  localSpeaking ? "border-[#2bffff] ring-2 ring-[#2bffff]/30" : "border-white/10"
                }`}
              >
                {localVideoTrack ? (
                  <TrackVideo track={localVideoTrack} muted className="size-full object-cover" />
                ) : (
                  <div className="flex flex-col items-center gap-2">
                    <span className="grid size-14 place-items-center rounded-full bg-[#2bffff]/15 text-lg font-bold text-[#2bffff]">
                      {initialsFromName(localName)}
                    </span>
                    <span className="text-xs text-white/50">Camera off</span>
                  </div>
                )}
                <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between rounded-lg bg-black/60 px-2.5 py-1 text-[11px] backdrop-blur-sm">
                  <span className="truncate font-semibold">
                    You {connection.permissions.is_instructor ? "(Instructor)" : ""}
                  </span>
                  <span className="flex items-center gap-1.5">
                    <QualityBadge quality={localQuality} />
                    {micOn ? <Mic size={12} className="text-emerald-400" /> : <MicOff size={12} className="text-rose-400" />}
                  </span>
                </div>
              </div>

              {/* Remote Participant Tiles */}
              {remoteTiles.map((tile) => (
                <div
                  key={tile.identity}
                  className={`relative flex min-h-[180px] items-center justify-center overflow-hidden rounded-xl border bg-[#061315] ${
                    tile.isSpeaking ? "border-[#2bffff] ring-2 ring-[#2bffff]/30" : "border-white/10"
                  }`}
                >
                  {tile.screenTrack ? (
                    <TrackVideo track={tile.screenTrack} className="size-full object-contain bg-black" />
                  ) : tile.videoTrack ? (
                    <TrackVideo track={tile.videoTrack} className="size-full object-cover" />
                  ) : (
                    <div className="flex flex-col items-center gap-2">
                      <span className="grid size-14 place-items-center rounded-full bg-white/10 text-lg font-bold text-white/85">
                        {initialsFromName(tile.name)}
                      </span>
                      <span className="text-xs text-white/45">Camera off</span>
                    </div>
                  )}
                  <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between rounded-lg bg-black/60 px-2.5 py-1 text-[11px] backdrop-blur-sm">
                    <span className="truncate font-semibold">
                      {tile.name} {tile.isInstructor ? "· Instructor" : ""}
                    </span>
                    <span className="flex items-center gap-1.5">
                      <QualityBadge quality={tile.quality} />
                      {tile.isMicEnabled ? (
                        <Mic size={12} className="text-emerald-400" />
                      ) : (
                        <MicOff size={12} className="text-rose-400" />
                      )}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            /* Speaker / Presentation View */
            <div className="relative flex min-h-0 flex-1 flex-col">
              <div className="relative flex-1 overflow-hidden">
                {localScreenTrack && !screenTile ? (
                  <TrackVideo track={localScreenTrack} muted className="size-full object-contain bg-black" />
                ) : primaryTile?.screenTrack ? (
                  <TrackVideo track={primaryTile.screenTrack} className="size-full object-contain bg-black" />
                ) : primaryTile?.videoTrack ? (
                  <TrackVideo track={primaryTile.videoTrack} className="size-full object-cover" />
                ) : !primaryTile && localVideoTrack ? (
                  <TrackVideo track={localVideoTrack} muted className="size-full object-cover" />
                ) : (
                  <div className="grid size-full place-items-center p-6 text-center">
                    <div>
                      <span className="mx-auto grid size-20 place-items-center rounded-2xl border border-[#2bffff]/25 bg-[#2bffff]/10 text-2xl font-extrabold text-[#2bffff]">
                        {primaryTile ? initialsFromName(primaryTile.name) : session.instructor.initials}
                      </span>
                      <p className="mt-4 text-base font-bold text-white">
                        {primaryTile
                          ? primaryTile.name
                          : connState === "connected"
                          ? `Connected to ${session.title}`
                          : connState === "reconnecting"
                          ? "Reconnecting to classroom..."
                          : "Joining LiveKit classroom..."}
                      </p>
                      <p className="mt-1 text-xs text-white/45">
                        {primaryTile
                          ? "Camera is turned off"
                          : "Waiting for instructor camera or screen share stream."}
                      </p>
                    </div>
                  </div>
                )}

                {/* Primary Speaker Label */}
                {primaryTile && (
                  <div className="absolute bottom-20 left-3 z-10 flex items-center gap-2 rounded-xl border border-white/10 bg-black/65 px-3 py-1.5 text-xs backdrop-blur-md">
                    <span className="font-semibold text-white">{primaryTile.name}</span>
                    {primaryTile.isInstructor && (
                      <span className="rounded-md bg-[#2bffff]/20 px-1.5 py-0.5 text-[10px] font-bold text-[#2bffff]">
                        Instructor
                      </span>
                    )}
                    {primaryTile.isMicEnabled ? (
                      <Mic size={12} className="text-emerald-400" />
                    ) : (
                      <MicOff size={12} className="text-rose-400" />
                    )}
                    <QualityBadge quality={primaryTile.quality} />
                  </div>
                )}

                {/* Secondary Participant Strip (shown when sharing screen or > 1 remote participant) */}
                {stripTiles.length > 0 && (
                  <div className="absolute bottom-20 left-3 right-3 z-10 flex gap-2 overflow-x-auto pb-1 sm:left-auto sm:max-w-[60%]">
                    {stripTiles.slice(0, 6).map((tile) => (
                      <div
                        key={`strip-${tile.identity}`}
                        className={`relative h-20 w-32 shrink-0 overflow-hidden rounded-xl border bg-[#061315] shadow-lg ${
                          tile.isSpeaking ? "border-[#2bffff]" : "border-white/15"
                        }`}
                      >
                        {tile.videoTrack ? (
                          <TrackVideo track={tile.videoTrack} className="size-full object-cover" />
                        ) : (
                          <div className="grid size-full place-items-center text-xs font-bold text-white/75">
                            {initialsFromName(tile.name)}
                          </div>
                        )}
                        <div className="absolute bottom-1 left-1.5 right-1.5 flex items-center justify-between rounded bg-black/65 px-1.5 py-0.5 text-[10px]">
                          <span className="truncate">{tile.name}</span>
                          {!tile.isMicEnabled && <MicOff size={10} className="shrink-0 text-rose-400" />}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Floating Repositionable & Resizable Self-View */}
              {(primaryTile || localScreenTrack) && showSelfView && (
                <div
                  className={`group absolute z-20 overflow-hidden rounded-xl border bg-[#061315] shadow-2xl transition-all ${selfCornerClass} ${selfSizeClass} ${
                    localSpeaking ? "border-[#2bffff] ring-2 ring-[#2bffff]/30" : "border-white/20"
                  }`}
                >
                  {localVideoTrack ? (
                    <TrackVideo track={localVideoTrack} muted className="size-full object-cover" />
                  ) : (
                    <div className="grid size-full place-items-center bg-[#061315]">
                      <span className="grid size-10 place-items-center rounded-full bg-[#2bffff]/15 text-xs font-bold text-[#2bffff]">
                        {initialsFromName(localName)}
                      </span>
                    </div>
                  )}
                  <div className="absolute right-1.5 top-1.5 flex gap-1 opacity-0 transition group-hover:opacity-100">
                    <button
                      type="button"
                      onClick={cycleSelfCorner}
                      title="Move self-view corner"
                      aria-label="Move self-view corner"
                      className="grid size-6 place-items-center rounded-md bg-black/70 text-white/80 hover:text-[#2bffff]"
                    >
                      <ArrowUpRight size={12} />
                    </button>
                    <button
                      type="button"
                      onClick={cycleSelfSize}
                      title="Resize self-view"
                      aria-label="Resize self-view"
                      className="grid size-6 place-items-center rounded-md bg-black/70 text-white/80 hover:text-[#2bffff]"
                    >
                      <Maximize2 size={11} />
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowSelfView(false)}
                      title="Hide self-view"
                      aria-label="Hide self-view"
                      className="grid size-6 place-items-center rounded-md bg-black/70 text-white/80 hover:text-rose-300"
                    >
                      <X size={12} />
                    </button>
                  </div>
                  <div className="absolute bottom-1 left-1.5 right-1.5 flex items-center justify-between rounded bg-black/65 px-1.5 py-0.5 text-[10px]">
                    <span>You</span>
                    {micOn ? <Mic size={10} className="text-emerald-400" /> : <MicOff size={10} className="text-rose-400" />}
                  </div>
                </div>
              )}

              {(primaryTile || localScreenTrack) && !showSelfView && (
                <button
                  type="button"
                  onClick={() => setShowSelfView(true)}
                  className="absolute bottom-20 right-3 z-20 rounded-lg border border-white/15 bg-black/70 px-2.5 py-1 text-[11px] font-semibold text-white/80 backdrop-blur-md hover:text-[#2bffff]"
                >
                  Show Self-View
                </button>
              )}
            </div>
          )}

          {/* Remote Audio Tracks */}
          {remoteTiles.map((tile) => (
            <TrackAudio key={`aud-${tile.identity}`} track={tile.audioTrack} />
          ))}

          {/* Floating Bottom Control Bar */}
          <div className="pointer-events-none absolute inset-x-0 bottom-3 z-30 flex justify-center px-3">
            <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-1.5 rounded-2xl border border-white/15 bg-[#061315]/90 px-2.5 py-2 shadow-2xl backdrop-blur-xl sm:gap-2 sm:px-3.5">
              <button
                type="button"
                disabled={!connection.permissions.sources.includes("microphone")}
                onClick={() => void toggleMic()}
                title={
                  !connection.permissions.sources.includes("microphone")
                    ? "Microphone disabled by instructor"
                    : micOn
                    ? "Mute microphone"
                    : "Unmute microphone"
                }
                aria-label={micOn ? "Mute microphone" : "Unmute microphone"}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition ${
                  micOn
                    ? "bg-white/10 text-white hover:bg-white/15"
                    : "bg-rose-500/20 text-rose-300 hover:bg-rose-500/30"
                } disabled:cursor-not-allowed disabled:opacity-40`}
              >
                {micOn ? <Mic size={15} /> : <MicOff size={15} />}
                <span className="hidden md:inline">{micOn ? "Mute" : "Unmute"}</span>
              </button>

              <button
                type="button"
                disabled={!connection.permissions.sources.includes("camera")}
                onClick={() => void toggleCam()}
                title={
                  !connection.permissions.sources.includes("camera")
                    ? "Camera disabled by instructor"
                    : camOn
                    ? "Turn camera off"
                    : "Turn camera on"
                }
                aria-label={camOn ? "Turn camera off" : "Turn camera on"}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition ${
                  camOn
                    ? "bg-white/10 text-white hover:bg-white/15"
                    : "bg-rose-500/20 text-rose-300 hover:bg-rose-500/30"
                } disabled:cursor-not-allowed disabled:opacity-40`}
              >
                {camOn ? <Video size={15} /> : <VideoOff size={15} />}
                <span className="hidden md:inline">{camOn ? "Stop Video" : "Start Video"}</span>
              </button>

              <button
                type="button"
                disabled={!connection.permissions.sources.includes("screen_share")}
                onClick={() => void toggleScreenShare()}
                title={
                  !connection.permissions.sources.includes("screen_share")
                    ? "Screen sharing disabled for students"
                    : screenOn
                    ? "Stop screen share"
                    : "Share screen"
                }
                aria-label={screenOn ? "Stop screen share" : "Share screen"}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition ${
                  screenOn
                    ? "bg-[#2bffff] text-black"
                    : "bg-white/10 text-white hover:bg-white/15"
                } disabled:cursor-not-allowed disabled:opacity-40`}
              >
                <MonitorUp size={15} />
                <span className="hidden md:inline">{screenOn ? "Stop Share" : "Share"}</span>
              </button>

              <div className="mx-0.5 hidden h-5 w-px bg-white/10 sm:block" />

              <button
                type="button"
                onClick={() => openSidebarTab("Chat")}
                title="Toggle Chat"
                aria-label="Toggle Chat"
                className={`relative inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition ${
                  sidebarOpen && panel === "Chat"
                    ? "bg-[#2bffff]/20 text-[#2bffff]"
                    : "bg-white/10 text-white hover:bg-white/15"
                }`}
              >
                <MessageSquare size={15} />
                <span className="hidden lg:inline">Chat</span>
                {unreadCount > 0 && (
                  <span className="absolute -right-1 -top-1 grid min-w-[18px] place-items-center rounded-full bg-[#2bffff] px-1 text-[10px] font-extrabold text-black">
                    {unreadCount > 99 ? "99+" : unreadCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => openSidebarTab("Participants")}
                title="Toggle Participants"
                aria-label="Toggle Participants"
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition ${
                  sidebarOpen && panel === "Participants"
                    ? "bg-[#2bffff]/20 text-[#2bffff]"
                    : "bg-white/10 text-white hover:bg-white/15"
                }`}
              >
                <Users size={15} />
                <span className="text-[11px]">{totalParticipants}</span>
              </button>

              <button
                type="button"
                onClick={() => void toggleFullscreen("classroom")}
                title={isFullscreen ? "Exit Fullscreen" : "Classroom Fullscreen"}
                aria-label={isFullscreen ? "Exit Fullscreen" : "Classroom Fullscreen"}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition ${
                  isFullscreen
                    ? "bg-[#2bffff]/20 text-[#2bffff]"
                    : "bg-white/10 text-white hover:bg-white/15"
                }`}
              >
                {isFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
              </button>

              <div className="mx-0.5 hidden h-5 w-px bg-white/10 sm:block" />

              {connection.permissions.is_instructor && onEndSession && (
                <button
                  type="button"
                  onClick={() => setConfirmEndOpen(true)}
                  title="End Class for All"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400 px-3 py-2 text-xs font-bold text-slate-950 hover:bg-amber-300"
                >
                  End for All
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  intentionalLeaveRef.current = true;
                  roomRef.current?.disconnect();
                  onLeave();
                }}
                title="Leave Class"
                aria-label="Leave Class"
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-rose-500"
              >
                <PhoneOff size={15} />
                <span>Leave</span>
              </button>
            </div>
          </div>
        </div>

        {/* Collapsible & Responsive Right Sidebar (Drawer on Mobile/Tablet, Panel on Desktop) */}
        {sidebarOpen && (
          <aside
            className={`flex flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#051214] p-3 shadow-2xl ${
              "fixed inset-x-2 bottom-2 top-20 z-40 sm:inset-x-auto sm:right-3 sm:top-20 sm:w-[360px] lg:static lg:z-auto lg:w-auto"
            } ${isFullscreen ? "lg:h-full" : "lg:h-[calc(100vh-215px)]"}`}
          >
            <div className="flex items-center gap-1.5">
              <div className="flex flex-1 gap-1 rounded-xl bg-white/[.04] p-1">
                {(["Chat", "Participants", "Session Info"] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => {
                      setPanel(tab);
                      if (tab === "Chat") setUnreadCount(0);
                    }}
                    className={`relative flex-1 rounded-lg px-2 py-2 text-[11px] font-bold transition ${
                      panel === tab ? "bg-[#2bffff]/15 text-[#2bffff]" : "text-white/55 hover:text-white"
                    }`}
                  >
                    {tab}
                    {tab === "Chat" && unreadCount > 0 && panel !== "Chat" && (
                      <span className="ml-1 inline-block rounded-full bg-[#2bffff] px-1.5 text-[9px] font-extrabold text-black">
                        {unreadCount}
                      </span>
                    )}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setSidebarWide((w) => !w)}
                title={sidebarWide ? "Standard width" : "Widen sidebar"}
                aria-label={sidebarWide ? "Standard sidebar width" : "Widen sidebar"}
                className="hidden lg:grid size-8 place-items-center rounded-lg border border-white/10 text-white/50 hover:text-white"
              >
                <ArrowUpRight size={13} />
              </button>
              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                title="Close sidebar"
                aria-label="Close sidebar"
                className="grid size-8 place-items-center rounded-lg border border-white/10 text-white/55 hover:text-white"
              >
                <X size={14} />
              </button>
            </div>

            {panel === "Chat" ? (
              <div className="relative mt-3 flex min-h-0 flex-1 flex-col">
                <div
                  ref={chatScrollRef}
                  onScroll={handleChatScroll}
                  className="flex-1 space-y-2.5 overflow-y-auto pr-1"
                >
                  {messages.length === 0 ? (
                    <div className="grid h-full place-items-center py-10 text-center">
                      <div className="max-w-[220px]">
                        <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-[#2bffff]/10 text-[#2bffff]">
                          <MessageSquare size={20} />
                        </span>
                        <p className="mt-3 text-xs font-bold text-white">No messages yet</p>
                        <p className="mt-1 text-[11px] text-white/45">
                          Ask questions or share notes with everyone in this live class.
                        </p>
                      </div>
                    </div>
                  ) : (
                    messages.map((m) => (
                      <div key={m.id} className={`flex flex-col ${m.isSelf ? "items-end" : "items-start"}`}>
                        <div className="mb-1 flex items-center gap-1.5 px-1 text-[10px] text-white/45">
                          <span className="font-semibold text-white/75">{m.sender}</span>
                          {m.isInstructor && (
                            <span className="rounded bg-[#2bffff]/15 px-1 py-0.5 text-[9px] font-bold text-[#2bffff]">
                              Instructor
                            </span>
                          )}
                          <span>{m.time}</span>
                        </div>
                        <div
                          className={`max-w-[85%] rounded-2xl px-3 py-2 text-xs leading-relaxed ${
                            m.isSelf
                              ? "rounded-tr-sm bg-[#2bffff]/18 text-white border border-[#2bffff]/25"
                              : "rounded-tl-sm bg-white/[.06] text-white/90 border border-white/10"
                          }`}
                        >
                          {m.text}
                        </div>
                      </div>
                    ))
                  )}
                </div>

                {hasNewBelow && (
                  <button
                    type="button"
                    onClick={scrollToLatest}
                    className="absolute bottom-14 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full bg-[#2bffff] px-3 py-1 text-[10px] font-bold text-black shadow-lg"
                  >
                    <ArrowDown size={12} /> New messages
                  </button>
                )}

                {emojiOpen && (
                  <div className="mb-2 flex flex-wrap gap-1.5 rounded-xl border border-white/10 bg-[#081c1f] p-2">
                    {QUICK_EMOJIS.map((emoji) => (
                      <button
                        key={emoji}
                        type="button"
                        onClick={() => setChatText((t) => `${t}${emoji}`)}
                        className="grid size-7 place-items-center rounded-lg text-sm hover:bg-white/10"
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                )}

                <form onSubmit={sendChat} className="mt-2.5 flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={!connection.permissions.can_publish_data}
                    onClick={() => setEmojiOpen((v) => !v)}
                    aria-label="Insert emoji"
                    className="grid size-9 shrink-0 place-items-center rounded-xl border border-white/10 bg-black/25 text-white/60 hover:text-[#2bffff] disabled:opacity-40"
                  >
                    <Smile size={15} />
                  </button>
                  <input
                    value={chatText}
                    onChange={(e) => setChatText(e.target.value)}
                    disabled={!connection.permissions.can_publish_data}
                    placeholder={
                      connection.permissions.can_publish_data ? "Message classroom..." : "Chat disabled by instructor"
                    }
                    className="min-w-0 flex-1 rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-xs text-white outline-none focus:border-[#2bffff]/45"
                  />
                  <button
                    type="submit"
                    disabled={!connection.permissions.can_publish_data || !chatText.trim() || sendingChat}
                    aria-label="Send message"
                    className="grid size-9 shrink-0 place-items-center rounded-xl bg-[#2bffff] text-black transition hover:brightness-110 disabled:opacity-40"
                  >
                    <Send size={14} />
                  </button>
                </form>
              </div>
            ) : panel === "Participants" ? (
              <div className="mt-3 flex-1 space-y-2 overflow-y-auto pr-1">
                <div
                  className={`flex items-center justify-between rounded-xl border px-3 py-2.5 text-xs ${
                    localSpeaking ? "border-[#2bffff]/40 bg-[#2bffff]/10" : "border-white/5 bg-white/[.04]"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="grid size-7 shrink-0 place-items-center rounded-full bg-[#2bffff]/20 text-[10px] font-bold text-[#2bffff]">
                      {initialsFromName(localName)}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate font-bold text-white">You</p>
                      <p className="text-[10px] text-white/45">
                        {connection.permissions.is_instructor ? "Instructor" : "Student"}
                        {localSpeaking ? " · Speaking" : ""}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 text-white/65">
                    {micOn ? <Mic size={13} className="text-emerald-400" /> : <MicOff size={13} className="text-rose-400" />}
                    {camOn ? <Video size={13} className="text-[#2bffff]" /> : <VideoOff size={13} className="text-white/35" />}
                  </div>
                </div>

                {remoteTiles.map((t) => (
                  <div
                    key={t.identity}
                    className={`flex items-center justify-between rounded-xl border px-3 py-2.5 text-xs ${
                      t.isSpeaking ? "border-[#2bffff]/40 bg-[#2bffff]/10" : "border-white/5 bg-white/[.04]"
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="grid size-7 shrink-0 place-items-center rounded-full bg-white/10 text-[10px] font-bold text-white">
                        {initialsFromName(t.name)}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-white">{t.name}</p>
                        <p className="text-[10px] text-white/45">
                          {t.isInstructor ? "Instructor" : "Student"}
                          {t.isSpeaking ? " · Speaking" : ""}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 text-white/65">
                      <QualityBadge quality={t.quality} />
                      {t.isMicEnabled ? (
                        <Mic size={13} className="text-emerald-400" />
                      ) : (
                        <MicOff size={13} className="text-rose-400" />
                      )}
                      {t.isCamEnabled ? (
                        <Video size={13} className="text-[#2bffff]" />
                      ) : (
                        <VideoOff size={13} className="text-white/35" />
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="mt-3 flex-1 space-y-3 overflow-y-auto pr-1 text-xs text-white/75">
                <div className="rounded-xl border border-white/10 bg-white/[.03] p-3.5">
                  <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider text-[#2bffff]">
                    <Info size={12} /> Session Details
                  </div>
                  <p className="mt-2 text-sm font-bold text-white">{session.title}</p>
                  <p className="mt-1 text-[11px] leading-relaxed text-white/55">
                    {session.description || "Live interactive classroom session."}
                  </p>
                </div>
                <div className="space-y-2 rounded-xl border border-white/10 bg-white/[.03] p-3.5 text-[11px]">
                  <div className="flex justify-between gap-3">
                    <span className="text-white/45">Course / Batch</span>
                    <span className="text-right font-semibold text-white">{session.course.title}</span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-white/45">Instructor</span>
                    <span className="text-right font-semibold text-white">{session.instructor.name}</span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-white/45">Elapsed / Scheduled</span>
                    <span className="font-semibold text-white">
                      {formatDuration(elapsedSeconds)} / {session.duration_minutes} min
                    </span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-white/45">Participants</span>
                    <span className="font-semibold text-white">{totalParticipants} connected</span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-white/45">Attendance Threshold</span>
                    <span className="font-semibold text-white">{session.attendance_threshold_pct}%</span>
                  </div>
                </div>
              </div>
            )}
          </aside>
        )}
      </div>

      {/* End Class Confirmation Modal (Instructors/Admins Only) */}
      {confirmEndOpen && connection.permissions.is_instructor && onEndSession && (
        <div className="fixed inset-0 z-[110] grid place-items-center bg-black/70 p-4 backdrop-blur-sm">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="end-class-title"
            className="w-full max-w-sm rounded-2xl border border-amber-400/25 bg-[#061315] p-5 text-white shadow-2xl"
          >
            <div className="flex items-center gap-3 text-amber-300">
              <span className="grid size-10 place-items-center rounded-xl bg-amber-400/15">
                <AlertTriangle size={20} />
              </span>
              <div>
                <h3 id="end-class-title" className="text-sm font-bold text-white">
                  End class for everyone?
                </h3>
                <p className="text-[11px] text-white/55">This closes the LiveKit room and finalizes attendance.</p>
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmEndOpen(false)}
                className="rounded-xl border border-white/15 px-3.5 py-2 text-xs font-semibold text-white/80 hover:bg-white/5"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={endingSession}
                onClick={() => void handleConfirmEndSession()}
                className="rounded-xl bg-amber-400 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-amber-300 disabled:opacity-50"
              >
                {endingSession ? "Ending..." : "End Class for All"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
