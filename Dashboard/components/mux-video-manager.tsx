"use client";

import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import {
  AlertTriangle,
  CheckCircle2,
  Clock3,
  Download,
  Eye,
  FileText,
  Film,
  LoaderCircle,
  Play,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  Video,
  X,
} from "lucide-react";
import { api } from "./commerce-manager";

const MuxPlayer = dynamic(() => import("@mux/mux-player-react"), { ssr: false });

export type MuxVideoRecord = {
  id: string;
  upload_id: string | null;
  asset_id: string | null;
  playback_id: string;
  playback_policy: string;
  status: "waiting_for_upload" | "uploading" | "processing" | "ready" | "errored" | "cancelled";
  ready: boolean;
  filename: string;
  file_size: number | null;
  content_type: string;
  duration_seconds: number | null;
  duration_formatted: string;
  aspect_ratio: string;
  max_width: number | null;
  max_height: number | null;
  thumbnail_time: number | null;
  error_message: string;
  course_id: number | null;
  course_title: string;
  created_at: string;
  ready_at: string | null;
  updated_at: string;
  lessons?: {
    id: number;
    title: string;
    published: boolean;
    module_id: number;
    module_title: string;
    course_id: number;
    course_title: string;
    course_published: boolean;
  }[];
  in_published_course?: boolean;
};

export type S3DocumentRecord = {
  id: string;
  title: string;
  filename: string;
  content_type: string;
  file_size: number;
  status: "pending" | "uploaded" | "failed";
  course_id: number | null;
  lesson_id: number | null;
  created_at: string;
  uploaded_at: string | null;
};

export type SignedPlaybackBundle = {
  playback_id: string;
  playback_token: string;
  thumbnail_token: string;
  storyboard_token: string;
  thumbnail_url: string;
  expires_at: number;
  environment?: string;
};

const ALLOWED_VIDEO_EXTENSIONS = [".mp4", ".webm", ".mov", ".mkv", ".mpeg", ".mpg", ".ogv"];
const ALLOWED_VIDEO_MIMES = [
  "video/mp4",
  "video/webm",
  "video/quicktime",
  "video/x-matroska",
  "video/mpeg",
  "video/ogg",
];

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || Number.isNaN(bytes) || bytes <= 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  const gb = mb / 1024;
  return `${gb.toFixed(2)} GB`;
}

export function validateClientVideoFile(file: File, maxSizeBytes = 5 * 1024 * 1024 * 1024): string | null {
  const lower = file.name.toLowerCase();
  if (!ALLOWED_VIDEO_EXTENSIONS.some((ext) => lower.endsWith(ext))) {
    return "Invalid file type. Allowed video formats: MP4, WebM, MOV, MKV, MPEG, OGG.";
  }
  if (file.type && !ALLOWED_VIDEO_MIMES.includes(file.type.split(";")[0].trim().toLowerCase())) {
    return "Invalid video MIME type. Please select a supported video file.";
  }
  if (file.size <= 0) {
    return "The selected video file is empty.";
  }
  if (file.size > maxSizeBytes) {
    return `Video exceeds the maximum upload size of ${formatBytes(maxSizeBytes)}.`;
  }
  return null;
}

export function MuxStatusBadge({ status }: { status: MuxVideoRecord["status"] | string | null | undefined }) {
  const normalized = status || "none";
  if (normalized === "ready") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/25 bg-emerald-400/10 px-2.5 py-0.5 text-[10px] font-bold text-emerald-300">
        <CheckCircle2 size={11} /> Ready
      </span>
    );
  }
  if (normalized === "processing") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/25 bg-amber-400/10 px-2.5 py-0.5 text-[10px] font-bold text-amber-200">
        <LoaderCircle size={11} className="animate-spin" /> Processing on Mux
      </span>
    );
  }
  if (normalized === "uploading" || normalized === "waiting_for_upload") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-[#2bffff]/25 bg-[#2bffff]/10 px-2.5 py-0.5 text-[10px] font-bold text-[#2bffff]">
        <LoaderCircle size={11} className="animate-spin" /> Uploading
      </span>
    );
  }
  if (normalized === "errored") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-red-400/25 bg-red-400/10 px-2.5 py-0.5 text-[10px] font-bold text-red-300">
        <AlertTriangle size={11} /> Failed
      </span>
    );
  }
  if (normalized === "cancelled") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/5 px-2.5 py-0.5 text-[10px] font-bold text-white/50">
        Cancelled
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/[.04] px-2.5 py-0.5 text-[10px] font-bold text-white/45">
      No video
    </span>
  );
}

/**
 * Direct-to-Mux browser video uploader for Admin Course Wizard & Curriculum Editor.
 * Uploads binary video directly from the browser to the Mux Direct Upload URL (never via Django).
 * Waits for verified Mux webhook confirmation before showing "Ready".
 */
export function MuxLessonUploader({
  courseId,
  lessonId,
  initialVideo,
  onVideoChanged,
}: {
  courseId?: number | null;
  lessonId?: number | null;
  initialVideo?: MuxVideoRecord | null;
  onVideoChanged: (video: MuxVideoRecord | null) => void;
}) {
  const [video, setVideo] = useState<MuxVideoRecord | null>(initialVideo ?? null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [progress, setProgress] = useState<number>(0);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [previewPlayback, setPreviewPlayback] = useState<SignedPlaybackBundle | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const xhrRef = useRef<XMLHttpRequest | null>(null);

  useEffect(() => {
    setVideo(initialVideo ?? null);
  }, [initialVideo?.id, initialVideo?.status, initialVideo?.ready]);

  // Poll video status while in "processing" state so UI updates automatically once Mux webhook arrives
  useEffect(() => {
    if (!video || video.status !== "processing") return;
    let active = true;
    const interval = window.setInterval(async () => {
      try {
        const res = await api<{ video: MuxVideoRecord }>(`admin/mux/uploads/${video.id}/`);
        if (!active) return;
        setVideo(res.video);
        onVideoChanged(res.video);
      } catch {
        // Ignore transient polling errors
      }
    }, 4000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [video?.id, video?.status]);

  const startDirectUpload = async (file: File, force = false) => {
    const validationErr = validateClientVideoFile(file);
    if (validationErr) {
      setError(validationErr);
      return;
    }
    setSelectedFile(file);
    setError("");
    setProgress(0);
    setUploading(true);
    setPreviewPlayback(null);

    let createdVideo: MuxVideoRecord | null = null;
    try {
      const created = await api<{
        video: MuxVideoRecord;
        upload_url: string;
        upload_id: string;
      }>("admin/mux/uploads/", {
        method: "POST",
        body: JSON.stringify({
          filename: file.name,
          content_type: file.type || "video/mp4",
          file_size: file.size,
          course_id: courseId ?? null,
          lesson_id: lessonId ?? null,
          force,
        }),
      });
      createdVideo = created.video;
      setVideo(created.video);
      onVideoChanged(created.video);

      await api(`admin/mux/uploads/${created.video.id}/`, {
        method: "POST",
        body: JSON.stringify({ action: "uploading" }),
      }).catch(() => null);

      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhrRef.current = xhr;
        xhr.open("PUT", created.upload_url, true);
        xhr.setRequestHeader("Content-Type", file.type || "application/octet-stream");

        xhr.upload.onprogress = (event) => {
          if (event.lengthComputable && event.total > 0) {
            setProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)));
          }
        };

        xhr.onload = () => {
          if (xhr.status >= 200 && xhr.status < 300) {
            setProgress(100);
            resolve();
          } else {
            reject(new Error(`Direct upload to Mux failed with status ${xhr.status}.`));
          }
        };

        xhr.onerror = () => {
          reject(new Error("Network interruption while uploading video to Mux. Check your connection and retry."));
        };

        xhr.onabort = () => {
          reject(new Error("UPLOAD_CANCELLED"));
        };

        xhr.send(file);
      });

      // Notify backend that browser transfer completed -> sets status to PROCESSING (waits for Mux webhook)
      const completed = await api<{ video: MuxVideoRecord }>(`admin/mux/uploads/${created.video.id}/`, {
        method: "POST",
        body: JSON.stringify({ action: "upload_completed" }),
      });
      setVideo(completed.video);
      onVideoChanged(completed.video);
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : "Video upload failed.";
      if (message === "UPLOAD_CANCELLED") {
        setError("Upload was cancelled.");
      } else {
        setError(message);
        if (createdVideo) {
          const failed = await api<{ video: MuxVideoRecord }>(`admin/mux/uploads/${createdVideo.id}/`, {
            method: "POST",
            body: JSON.stringify({ action: "upload_failed", error_message: message }),
          }).catch(() => null);
          if (failed?.video) {
            setVideo(failed.video);
            onVideoChanged(failed.video);
          }
        }
      }
    } finally {
      xhrRef.current = null;
      setUploading(false);
    }
  };

  const cancelUpload = async () => {
    if (xhrRef.current) {
      xhrRef.current.abort();
      xhrRef.current = null;
    }
    if (video) {
      try {
        const res = await api<{ video: MuxVideoRecord }>(`admin/mux/uploads/${video.id}/`, {
          method: "POST",
          body: JSON.stringify({ action: "cancel" }),
        });
        setVideo(res.video);
        onVideoChanged(res.video);
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : "Could not cancel upload.");
      }
    }
    setUploading(false);
    setProgress(0);
  };

  const retrySyncStatus = async () => {
    if (!video) return;
    setError("");
    try {
      const res = await api<{ video: MuxVideoRecord }>(`admin/mux/uploads/${video.id}/`, {
        method: "POST",
        body: JSON.stringify({ action: "retry_sync" }),
      });
      setVideo(res.video);
      onVideoChanged(res.video);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not sync status with Mux.");
    }
  };

  const removeVideo = async () => {
    if (!video) {
      setSelectedFile(null);
      onVideoChanged(null);
      return;
    }
    setError("");
    try {
      if (lessonId) {
        await api(`admin/mux/uploads/${video.id}/`, {
          method: "POST",
          body: JSON.stringify({ action: "detach", lesson_id: lessonId }),
        });
      }
      setVideo(null);
      setSelectedFile(null);
      setPreviewPlayback(null);
      setProgress(0);
      onVideoChanged(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Video could not be removed.");
    }
  };

  const openAdminPreview = async () => {
    if (!video || !video.ready) return;
    setPreviewLoading(true);
    setError("");
    try {
      const res = await api<{ playback: SignedPlaybackBundle }>(`admin/mux/uploads/${video.id}/`, {
        method: "POST",
        body: JSON.stringify({ action: "preview_token" }),
      });
      setPreviewPlayback(res.playback);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load video preview.");
    } finally {
      setPreviewLoading(false);
    }
  };

  return (
    <div className="rounded-xl border border-white/10 bg-black/20 p-3.5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Film size={15} className="text-[#2bffff]" />
          <span className="text-xs font-bold">Mux Recorded Video</span>
          <MuxStatusBadge status={uploading ? "uploading" : video?.status} />
        </div>
        <input
          ref={fileInputRef}
          type="file"
          accept="video/mp4,video/webm,video/quicktime,video/x-matroska,.mp4,.webm,.mov,.mkv"
          className="sr-only"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void startDirectUpload(file, true);
            event.currentTarget.value = "";
          }}
        />
        <div className="flex flex-wrap items-center gap-1.5">
          {!uploading && !video && (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#2bffff] px-3 py-1.5 text-[10px] font-bold text-black"
            >
              <Upload size={12} /> Select Video File
            </button>
          )}
          {uploading && (
            <button
              type="button"
              onClick={() => void cancelUpload()}
              className="inline-flex items-center gap-1 rounded-lg border border-red-400/30 bg-red-400/10 px-2.5 py-1 text-[10px] font-bold text-red-200"
            >
              <X size={12} /> Cancel Upload
            </button>
          )}
          {!uploading && video && (
            <>
              {video.ready && (
                <button
                  type="button"
                  disabled={previewLoading}
                  onClick={() => void openAdminPreview()}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#2bffff]/30 bg-[#2bffff]/10 px-2.5 py-1 text-[10px] font-bold text-[#2bffff]"
                >
                  <Play size={11} /> {previewLoading ? "Loading…" : "Preview"}
                </button>
              )}
              {(video.status === "processing" || video.status === "errored") && (
                <button
                  type="button"
                  onClick={() => void retrySyncStatus()}
                  className="inline-flex items-center gap-1 rounded-lg border border-white/15 px-2.5 py-1 text-[10px] font-bold text-white/75 hover:bg-white/5"
                >
                  <RefreshCw size={11} /> Check Status
                </button>
              )}
              {(video.status === "errored" || video.status === "cancelled") && selectedFile && (
                <button
                  type="button"
                  onClick={() => void startDirectUpload(selectedFile, true)}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#2bffff] px-2.5 py-1 text-[10px] font-bold text-black"
                >
                  <RefreshCw size={11} /> Retry Upload
                </button>
              )}
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1 rounded-lg border border-white/15 px-2.5 py-1 text-[10px] font-bold text-white/75 hover:bg-white/5"
              >
                <Upload size={11} /> Replace Video
              </button>
              <button
                type="button"
                onClick={() => void removeVideo()}
                className="inline-flex items-center gap-1 rounded-lg border border-red-400/20 px-2.5 py-1 text-[10px] font-bold text-red-300 hover:bg-red-400/10"
              >
                <Trash2 size={11} /> Remove
              </button>
            </>
          )}
        </div>
      </div>

      {(video || selectedFile) && (
        <div className="rounded-lg border border-white/[.07] bg-white/[.02] p-2.5 text-[10px] space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-white/85 truncate">
              {video?.filename || selectedFile?.name || "Course video"}
            </span>
            <span className="text-white/45">
              {formatBytes(video?.file_size ?? selectedFile?.size)}
              {video?.duration_formatted ? ` · ${video.duration_formatted}` : ""}
              {video?.aspect_ratio ? ` · ${video.aspect_ratio}` : ""}
            </span>
          </div>

          {(uploading || progress > 0) && (
            <div className="space-y-1">
              <div className="flex justify-between text-[9px] text-white/55">
                <span>{uploading ? "Uploading directly to Mux…" : "Upload transfer complete"}</span>
                <span className="font-bold text-[#2bffff]">{progress}%</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full bg-[#2bffff] transition-all duration-200"
                  style={{ width: `${progress}%` }}
                />
              </div>
            </div>
          )}

          {video?.status === "processing" && !uploading && (
            <p className="text-[10px] text-amber-200/90">
              Upload complete. Mux is encoding and preparing signed adaptive streams. This status updates to Ready automatically when the Mux webhook is verified.
            </p>
          )}

          {video?.status === "errored" && (
            <p className="text-[10px] text-red-300" role="alert">
              {video.error_message || "Video upload or encoding failed. Retry or select another file."}
            </p>
          )}
        </div>
      )}

      {error && (
        <p className="rounded-lg border border-red-400/20 bg-red-400/5 px-2.5 py-2 text-[10px] text-red-200" role="alert">
          {error}
        </p>
      )}

      {previewPlayback && (
        <div className="space-y-2 pt-1">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-[#2bffff]">Signed Admin Video Preview</span>
            <button
              type="button"
              onClick={() => setPreviewPlayback(null)}
              className="text-[10px] text-white/50 hover:text-white"
            >
              Close preview
            </button>
          </div>
          <div className="overflow-hidden rounded-xl border border-white/10 bg-black aspect-video">
            <MuxPlayer
              playbackId={previewPlayback.playback_id}
              tokens={{
                playback: previewPlayback.playback_token,
                thumbnail: previewPlayback.thumbnail_token,
                storyboard: previewPlayback.storyboard_token,
              }}
              streamType="on-demand"
              playbackRates={[0.5, 0.75, 1, 1.25, 1.5, 2]}
              style={{ width: "100%", height: "100%" }}
            />
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Private AWS S3 Document / PDF Uploader for Lesson & Course Resources.
 * Uploads directly to S3 using a short-lived presigned PUT URL, then confirms with Django.
 */
export function S3LessonDocumentUploader({
  courseId,
  lessonId,
  documents,
  onDocumentsChanged,
}: {
  courseId?: number | null;
  lessonId?: number | null;
  documents: S3DocumentRecord[];
  onDocumentsChanged: (docs: S3DocumentRecord[]) => void;
}) {
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  const uploadDocument = async (file: File) => {
    setError("");
    setProgress(0);
    setUploading(true);
    try {
      const presigned = await api<{
        document: S3DocumentRecord;
        upload_url: string;
        content_type: string;
      }>("admin/s3/presign-upload/", {
        method: "POST",
        body: JSON.stringify({
          filename: file.name,
          title: file.name.replace(/\.[^.]+$/, ""),
          content_type: file.type || "application/pdf",
          file_size: file.size,
          course_id: courseId ?? null,
          lesson_id: lessonId ?? null,
        }),
      });

      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open("PUT", presigned.upload_url, true);
        xhr.setRequestHeader("Content-Type", presigned.content_type);
        xhr.upload.onprogress = (event) => {
          if (event.lengthComputable && event.total > 0) {
            setProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)));
          }
        };
        xhr.onload = () => {
          if (xhr.status >= 200 && xhr.status < 300) resolve();
          else reject(new Error(`S3 upload failed with HTTP ${xhr.status}.`));
        };
        xhr.onerror = () => reject(new Error("Network error while uploading document to AWS S3."));
        xhr.send(file);
      });

      const confirmed = await api<{ document: S3DocumentRecord }>(
        `admin/s3/documents/${presigned.document.id}/`,
        {
          method: "POST",
          body: JSON.stringify({ action: "confirm", lesson_id: lessonId ?? null }),
        },
      );
      onDocumentsChanged([...documents, confirmed.document]);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Document could not be uploaded to S3.");
    } finally {
      setUploading(false);
      setProgress(0);
    }
  };

  const deleteDocument = async (docId: string) => {
    setError("");
    try {
      await api(`admin/s3/documents/${docId}/`, {
        method: "POST",
        body: JSON.stringify({ action: "delete" }),
      });
      onDocumentsChanged(documents.filter((item) => item.id !== docId));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not delete document.");
    }
  };

  const previewDocument = async (docId: string) => {
    try {
      const res = await api<{ access: { url: string } }>(`admin/s3/documents/${docId}/access/`);
      window.open(res.access.url, "_blank", "noopener,noreferrer");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not open document.");
    }
  };

  return (
    <div className="rounded-xl border border-white/10 bg-black/20 p-3.5 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <FileText size={14} className="text-[#2bffff]" />
          <span className="text-xs font-bold">Private AWS S3 Learning Documents (PDF / Notes)</span>
        </div>
        <input
          ref={inputRef}
          type="file"
          accept="application/pdf,.pdf,.docx,.pptx,.zip"
          className="sr-only"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void uploadDocument(file);
            event.currentTarget.value = "";
          }}
        />
        <button
          type="button"
          disabled={uploading}
          onClick={() => inputRef.current?.click()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#2bffff]/30 bg-[#2bffff]/10 px-3 py-1.5 text-[10px] font-bold text-[#2bffff] disabled:opacity-40"
        >
          <Upload size={11} /> {uploading ? `Uploading ${progress}%…` : "Upload PDF to S3"}
        </button>
      </div>

      {documents.length > 0 && (
        <div className="space-y-1.5">
          {documents.map((doc) => (
            <div
              key={doc.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/[.07] bg-white/[.02] px-2.5 py-2 text-[10px]"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold text-white/85">{doc.filename}</p>
                <p className="text-[9px] text-white/45">
                  {formatBytes(doc.file_size)} · {doc.status === "uploaded" ? "Private S3 Verified" : doc.status}
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                {doc.status === "uploaded" && (
                  <button
                    type="button"
                    onClick={() => void previewDocument(doc.id)}
                    className="rounded-md border border-white/10 px-2 py-1 text-[9px] font-bold text-[#2bffff]"
                  >
                    Preview
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void deleteDocument(doc.id)}
                  className="rounded-md border border-red-400/20 px-2 py-1 text-[9px] font-bold text-red-300"
                >
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {error && (
        <p className="rounded-lg border border-red-400/20 bg-red-400/5 px-2.5 py-1.5 text-[10px] text-red-200" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/**
 * Admin Video Management Interface (Section 10):
 * - View all course videos
 * - Search videos by course and lesson
 * - View upload and processing status, duration, and metadata
 * - Preview uploaded videos with signed tokens
 * - Replace, retry, and safely delete videos (protecting published courses)
 * - Identify video lessons without videos
 */
export function AdminVideoManager() {
  const [videos, setVideos] = useState<MuxVideoRecord[]>([]);
  const [missingLessons, setMissingLessons] = useState<
    {
      lesson_id: number;
      lesson_title: string;
      lesson_published: boolean;
      module_id: number;
      module_title: string;
      course_id: number;
      course_title: string;
      course_published: boolean;
    }[]
  >([]);
  const [muxConfigured, setMuxConfigured] = useState(true);
  const [signingConfigured, setSigningConfigured] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [tab, setTab] = useState<"videos" | "missing">("videos");
  const [previewVideo, setPreviewVideo] = useState<{
    video: MuxVideoRecord;
    playback: SignedPlaybackBundle;
  } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadVideos = async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (query.trim()) params.set("q", query.trim());
      if (statusFilter) params.set("status", statusFilter);
      const res = await api<{
        results: MuxVideoRecord[];
        lessons_without_videos: typeof missingLessons;
        mux_configured: boolean;
        signing_configured: boolean;
      }>(`admin/mux/videos/?${params.toString()}`);
      setVideos(res.results);
      setMissingLessons(res.lessons_without_videos);
      setMuxConfigured(res.mux_configured);
      setSigningConfigured(res.signing_configured);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load Mux video assets.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadVideos();
  }, [statusFilter]);

  const handlePreview = async (video: MuxVideoRecord) => {
    setBusyId(video.id);
    setError("");
    try {
      const res = await api<{ playback: SignedPlaybackBundle }>(`admin/mux/uploads/${video.id}/`, {
        method: "POST",
        body: JSON.stringify({ action: "preview_token" }),
      });
      setPreviewVideo({ video, playback: res.playback });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not generate preview token.");
    } finally {
      setBusyId(null);
    }
  };

  const handleSync = async (video: MuxVideoRecord) => {
    setBusyId(video.id);
    setError("");
    setNotice("");
    try {
      const res = await api<{ video: MuxVideoRecord }>(`admin/mux/uploads/${video.id}/`, {
        method: "POST",
        body: JSON.stringify({ action: "retry_sync" }),
      });
      setVideos((items) => items.map((item) => (item.id === video.id ? res.video : item)));
      setNotice(`Synced status for ${video.filename || video.id}: ${res.video.status}.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not sync video with Mux.");
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (video: MuxVideoRecord) => {
    if (video.in_published_course) {
      setError("Cannot delete a video that is used in a published course. Replace or detach it in the course curriculum first.");
      return;
    }
    const attachedCount = video.lessons?.length || 0;
    const confirmed = window.confirm(
      attachedCount > 0
        ? `Delete "${video.filename || video.id}"? It is currently attached to ${attachedCount} draft lesson(s) and will be detached.`
        : `Permanently delete video "${video.filename || video.id}" from LearnIsphere and Mux?`,
    );
    if (!confirmed) return;

    setBusyId(video.id);
    setError("");
    setNotice("");
    try {
      await api(`admin/mux/uploads/${video.id}/`, {
        method: "POST",
        body: JSON.stringify({ action: "delete", confirm: true }),
      });
      setVideos((items) => items.filter((item) => item.id !== video.id));
      setNotice("Video asset deleted safely.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Video could not be deleted.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[.18em] text-[#2bffff]/70">Mux Video Hosting</p>
          <h3 className="mt-1 text-xl font-bold">Course Video Library & Processing Status</h3>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setTab("videos")}
            className={`rounded-xl px-3.5 py-2 text-xs font-bold ${tab === "videos" ? "bg-[#2bffff] text-black" : "border border-white/10 text-white/60"}`}
          >
            Uploaded Videos ({videos.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("missing")}
            className={`rounded-xl px-3.5 py-2 text-xs font-bold ${tab === "missing" ? "bg-[#2bffff] text-black" : "border border-white/10 text-white/60"}`}
          >
            Lessons Missing Videos ({missingLessons.length})
          </button>
          <button
            type="button"
            onClick={() => void loadVideos()}
            className="rounded-xl border border-white/10 px-3 py-2 text-xs font-bold text-white/70 hover:bg-white/5"
          >
            Refresh
          </button>
        </div>
      </div>

      {(!muxConfigured || !signingConfigured) && (
        <div className="rounded-xl border border-amber-400/25 bg-amber-400/10 p-3 text-xs text-amber-200">
          {!muxConfigured
            ? "MUX_TOKEN_ID and MUX_TOKEN_SECRET are not configured in the backend environment yet."
            : "MUX_SIGNING_KEY_ID and MUX_SIGNING_PRIVATE_KEY are required for signed playback tokens."}
        </div>
      )}

      {error && (
        <p className="rounded-xl border border-red-400/20 bg-red-400/5 p-3 text-xs text-red-200" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="rounded-xl border border-emerald-400/20 bg-emerald-400/5 p-3 text-xs text-emerald-200" role="status">
          {notice}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        <div className="relative flex-1 min-w-[220px]">
          <Search size={14} className="absolute left-3 top-3 text-white/35" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") void loadVideos();
            }}
            placeholder="Search by course, lesson, filename, or Mux asset ID…"
            className="w-full rounded-xl border border-white/10 bg-white/[.03] py-2.5 pl-9 pr-3 text-xs outline-none focus:border-[#2bffff]/50"
          />
        </div>
        <select
          aria-label="Filter by video status"
          value={statusFilter}
          onChange={(event) => setStatusFilter(event.target.value)}
          className="rounded-xl border border-white/10 bg-[#071011] px-3 py-2.5 text-xs text-white/70"
        >
          <option value="">All statuses</option>
          <option value="ready">Ready</option>
          <option value="processing">Processing</option>
          <option value="uploading">Uploading</option>
          <option value="errored">Failed / Errored</option>
        </select>
        <button
          type="button"
          onClick={() => void loadVideos()}
          className="rounded-xl bg-[#2bffff] px-4 py-2.5 text-xs font-bold text-black"
        >
          Search
        </button>
      </div>

      {previewVideo && (
        <div className="glass-card rounded-2xl border border-[#2bffff]/25 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h4 className="text-sm font-bold">{previewVideo.video.filename || "Video Preview"}</h4>
              <p className="text-[10px] text-white/45">
                Asset {previewVideo.video.asset_id} · Signed Playback Policy
              </p>
            </div>
            <button
              type="button"
              onClick={() => setPreviewVideo(null)}
              className="rounded-lg border border-white/10 p-1.5 text-white/60 hover:text-white"
            >
              <X size={15} />
            </button>
          </div>
          <div className="aspect-video w-full max-w-3xl overflow-hidden rounded-xl bg-black">
            <MuxPlayer
              playbackId={previewVideo.playback.playback_id}
              tokens={{
                playback: previewVideo.playback.playback_token,
                thumbnail: previewVideo.playback.thumbnail_token,
                storyboard: previewVideo.playback.storyboard_token,
              }}
              streamType="on-demand"
              playbackRates={[0.5, 0.75, 1, 1.25, 1.5, 2]}
              style={{ width: "100%", height: "100%" }}
            />
          </div>
        </div>
      )}

      {loading ? (
        <div className="glass-card rounded-2xl border border-white/10 p-6 text-center text-xs text-white/50">
          Loading Mux video catalogue…
        </div>
      ) : tab === "videos" ? (
        <div className="space-y-3">
          {videos.map((video) => (
            <article key={video.id} className="glass-card rounded-2xl border border-white/10 p-4 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h4 className="text-sm font-bold">{video.filename || "Untitled Video Asset"}</h4>
                    <MuxStatusBadge status={video.status} />
                  </div>
                  <p className="mt-1 text-[11px] text-white/45">
                    {formatBytes(video.file_size)}
                    {video.duration_formatted ? ` · Duration: ${video.duration_formatted}` : ""}
                    {video.aspect_ratio ? ` · Aspect: ${video.aspect_ratio}` : ""}
                    {video.max_width && video.max_height ? ` · ${video.max_width}×${video.max_height}` : ""}
                  </p>
                  <p className="mt-1 text-[10px] text-white/35">
                    Asset ID: {video.asset_id || "Pending"} · Upload ID: {video.upload_id || "—"}
                  </p>
                  {video.lessons && video.lessons.length > 0 ? (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {video.lessons.map((item) => (
                        <span
                          key={item.id}
                          className="rounded-lg border border-white/10 bg-white/[.03] px-2 py-1 text-[10px] text-white/70"
                        >
                          {item.course_title} → {item.module_title} → <b>{item.title}</b>
                          {item.course_published ? " (Published)" : " (Draft)"}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="mt-2 text-[10px] text-amber-300/80">Not attached to any lesson</p>
                  )}
                  {video.error_message && (
                    <p className="mt-2 text-[10px] text-red-300">Error: {video.error_message}</p>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {video.ready && (
                    <button
                      type="button"
                      disabled={busyId === video.id}
                      onClick={() => void handlePreview(video)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#2bffff] px-3 py-2 text-[10px] font-bold text-black"
                    >
                      <Play size={12} /> Preview
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busyId === video.id}
                    onClick={() => void handleSync(video)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 px-3 py-2 text-[10px] font-bold text-white/75 hover:bg-white/5"
                  >
                    <RefreshCw size={12} /> Sync Status
                  </button>
                  <button
                    type="button"
                    disabled={busyId === video.id || Boolean(video.in_published_course)}
                    title={
                      video.in_published_course
                        ? "Used by a published course — replace or detach before deleting"
                        : "Delete video"
                    }
                    onClick={() => void handleDelete(video)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-red-400/25 px-3 py-2 text-[10px] font-bold text-red-300 hover:bg-red-400/10 disabled:opacity-35"
                  >
                    <Trash2 size={12} /> Delete
                  </button>
                </div>
              </div>
              <div className="border-t border-white/[.06] pt-2.5">
                <MuxLessonUploader
                  courseId={video.course_id}
                  lessonId={video.lessons?.[0]?.id ?? null}
                  initialVideo={video}
                  onVideoChanged={() => void loadVideos()}
                />
              </div>
            </article>
          ))}
          {videos.length === 0 && (
            <div className="glass-card rounded-2xl border border-white/10 p-6 text-center text-xs text-white/45">
              No Mux videos match your current filter.
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {missingLessons.map((item) => (
            <article key={item.lesson_id} className="glass-card rounded-2xl border border-white/10 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#2bffff]">
                    {item.course_title} · {item.module_title}
                  </span>
                  <h4 className="mt-1 text-sm font-bold">{item.lesson_title}</h4>
                </div>
                <span className="rounded-full border border-amber-400/25 bg-amber-400/10 px-2.5 py-1 text-[10px] font-bold text-amber-200">
                  Missing Mux Video
                </span>
              </div>
              <MuxLessonUploader
                courseId={item.course_id}
                lessonId={item.lesson_id}
                initialVideo={null}
                onVideoChanged={() => void loadVideos()}
              />
            </article>
          ))}
          {missingLessons.length === 0 && (
            <div className="glass-card rounded-2xl border border-white/10 p-6 text-center text-xs text-emerald-300">
              All video lessons have a Mux video asset attached!
            </div>
          )}
        </div>
      )}
    </div>
  );
}

