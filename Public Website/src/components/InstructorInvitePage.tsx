import { FormEvent, useEffect, useState } from "react";

async function fetchCsrfToken(): Promise<string> {
  const m = document.cookie.match(/(?:^|;\s*)csrftoken=([^;]+)/);
  if (m) return decodeURIComponent(m[1]);
  const res = await fetch("/api/auth/csrf/", { credentials: "same-origin" });
  const data = (await res.json().catch(() => ({}))) as { csrfToken?: string };
  return data.csrfToken || "";
}

export function InstructorInvitePage({ navigate }: { navigate: (to: string) => void }) {
  const token =
    typeof window !== "undefined"
      ? new URLSearchParams(window.location.search).get("token") || ""
      : "";
  const [status, setStatus] = useState<"checking" | "valid" | "invalid" | "done">("checking");
  const [inviteInfo, setInviteInfo] = useState<{ email: string; full_name: string } | null>(null);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!token) {
      setStatus("invalid");
      setError("Missing invitation token.");
      return;
    }
    fetch(`/api/auth/instructor-invitation/?token=${encodeURIComponent(token)}`, {
      credentials: "same-origin",
    })
      .then(async (res) => {
        const body = (await res.json().catch(() => ({}))) as {
          email?: string;
          full_name?: string;
          detail?: string;
        };
        if (!res.ok) throw new Error(body.detail || "Invalid or expired invitation.");
        setInviteInfo({ email: body.email || "", full_name: body.full_name || "" });
        setStatus("valid");
      })
      .catch((err: unknown) => {
        setStatus("invalid");
        setError(err instanceof Error ? err.message : "Invalid or expired invitation.");
      });
  }, [token]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    if (password.length < 12) {
      setError("Password must be at least 12 characters.");
      return;
    }
    if (password !== confirm) {
      setError("Passwords do not match.");
      return;
    }
    setSubmitting(true);
    try {
      const csrfToken = await fetchCsrfToken();
      const res = await fetch("/api/auth/instructor-invitation/", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": csrfToken,
        },
        body: JSON.stringify({ token, password }),
      });
      const body = (await res.json().catch(() => ({}))) as { detail?: string };
      if (!res.ok) throw new Error(body.detail || "Could not activate account.");
      setStatus("done");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not activate account.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="inner-page">
      <section className="section" style={{ maxWidth: 480, margin: "40px auto" }}>
        <div className="auth-card" style={{ padding: 28, borderRadius: 20 }}>
          <span className="eyebrow">Instructor Onboarding</span>
          <h1 style={{ marginTop: 10, fontSize: 24 }}>Activate Instructor Account</h1>

          {status === "checking" && <p style={{ marginTop: 12 }}>Validating your invitation link…</p>}

          {status === "invalid" && (
            <div style={{ marginTop: 16 }}>
              <p style={{ color: "#fda4af" }}>{error}</p>
              <button className="button" style={{ marginTop: 16 }} onClick={() => navigate("/login")}>
                Go to Login
              </button>
            </div>
          )}

          {status === "valid" && (
            <form onSubmit={handleSubmit} style={{ marginTop: 16, display: "grid", gap: 14 }}>
              <p style={{ fontSize: 13, opacity: 0.8 }}>
                Welcome <strong>{inviteInfo?.full_name || inviteInfo?.email}</strong>. Set your password to access the Instructor Portal.
              </p>
              {error && <p style={{ color: "#fda4af", fontSize: 13 }}>{error}</p>}
              <input
                type="password"
                required
                minLength={12}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="New password (at least 12 characters)"
              />
              <input
                type="password"
                required
                minLength={12}
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                placeholder="Confirm password"
              />
              <button className="button" type="submit" disabled={submitting}>
                {submitting ? "Activating…" : "Activate & Set Password"}
              </button>
            </form>
          )}

          {status === "done" && (
            <div style={{ marginTop: 16 }}>
              <p style={{ color: "#6ee7b7" }}>
                Your instructor account is now active! Sign in to access your Instructor Portal.
              </p>
              <button
                className="button"
                style={{ marginTop: 16 }}
                onClick={() => navigate("/login?next=/dashboard/instructor")}
              >
                Continue to Login
              </button>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}
