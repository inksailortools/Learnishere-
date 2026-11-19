import { useEffect, useState } from "react";
import { Award, CheckCircle2, ShieldAlert, XCircle } from "lucide-react";

interface VerificationResult {
  status: "valid" | "revoked" | "invalid";
  certificate_number?: string;
  student_name?: string;
  course_title?: string;
  qualification?: string;
  issue_date?: string | null;
  completion_date?: string;
  issuer_name?: string;
  revoked_at?: string | null;
  revocation_reason?: string;
  detail?: string;
}

export function CertificateVerifyPage({
  identifier,
  navigate,
}: {
  identifier: string;
  navigate: (path: string) => void;
}) {
  const [data, setData] = useState<VerificationResult | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetch(`/api/certificates/verify/${encodeURIComponent(identifier)}/`, {
      credentials: "omit",
    })
      .then(async (res) => {
        const json = (await res.json().catch(() => ({}))) as VerificationResult;
        if (active) {
          setData(
            json.status
              ? json
              : { status: "invalid", detail: json.detail || "Certificate could not be verified." }
          );
        }
      })
      .catch(() => {
        if (active) setData({ status: "invalid", detail: "Verification service unavailable." });
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [identifier]);

  return (
    <main className="inner-page">
      <section className="section" style={{ maxWidth: 680, margin: "0 auto", paddingTop: "3rem", paddingBottom: "4rem" }}>
        <div
          style={{
            borderRadius: 24,
            border: "1px solid rgba(43,255,255,0.2)",
            background: "rgba(6, 19, 21, 0.9)",
            padding: "2.25rem",
            boxShadow: "0 24px 60px rgba(0,0,0,0.4)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 20 }}>
            <Award size={28} color="#2bffff" />
            <div>
              <p style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: "0.14em", color: "#2bffff", fontWeight: 700 }}>
                LearnIsphere Credential Verification
              </p>
              <h1 style={{ fontSize: "1.5rem", fontWeight: 800, margin: 0 }}>Certificate Authenticity Check</h1>
            </div>
          </div>

          {loading ? (
            <p style={{ opacity: 0.75, fontSize: 14 }}>Verifying certificate record…</p>
          ) : data?.status === "valid" ? (
            <div>
              <div
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 8,
                  padding: "6px 14px",
                  borderRadius: 999,
                  background: "rgba(16, 185, 129, 0.15)",
                  border: "1px solid rgba(16, 185, 129, 0.4)",
                  color: "#34d399",
                  fontSize: 12,
                  fontWeight: 700,
                  marginBottom: 20,
                }}
              >
                <CheckCircle2 size={16} /> VALID CREDENTIAL
              </div>
              <div style={{ display: "grid", gap: 14, fontSize: 14 }}>
                <div>
                  <span style={{ opacity: 0.55, fontSize: 12, display: "block" }}>Certificate Number</span>
                  <strong style={{ fontFamily: "monospace", fontSize: 16 }}>{data.certificate_number}</strong>
                </div>
                <div>
                  <span style={{ opacity: 0.55, fontSize: 12, display: "block" }}>Awarded To</span>
                  <strong style={{ fontSize: 18, color: "#2bffff" }}>{data.student_name}</strong>
                </div>
                <div>
                  <span style={{ opacity: 0.55, fontSize: 12, display: "block" }}>Course Completed</span>
                  <strong>{data.course_title}</strong>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                  <div>
                    <span style={{ opacity: 0.55, fontSize: 12, display: "block" }}>Issue Date</span>
                    <strong>{data.issue_date ? new Date(data.issue_date).toLocaleDateString() : "—"}</strong>
                  </div>
                  <div>
                    <span style={{ opacity: 0.55, fontSize: 12, display: "block" }}>Issuing Organization</span>
                    <strong>{data.issuer_name || "LearnIsphere"}</strong>
                  </div>
                </div>
              </div>
            </div>
          ) : data?.status === "revoked" ? (
            <div>
              <div
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 8,
                  padding: "6px 14px",
                  borderRadius: 999,
                  background: "rgba(244, 63, 94, 0.15)",
                  border: "1px solid rgba(244, 63, 94, 0.4)",
                  color: "#fb7185",
                  fontSize: 12,
                  fontWeight: 700,
                  marginBottom: 16,
                }}
              >
                <ShieldAlert size={16} /> CERTIFICATE REVOKED
              </div>
              <p style={{ fontSize: 14, opacity: 0.85 }}>
                Certificate <strong>{data.certificate_number}</strong> ({data.course_title}) was revoked
                {data.revoked_at ? ` on ${new Date(data.revoked_at).toLocaleDateString()}` : ""}.
              </p>
              {data.revocation_reason && (
                <p style={{ fontSize: 13, opacity: 0.65, marginTop: 8 }}>Reason: {data.revocation_reason}</p>
              )}
            </div>
          ) : (
            <div>
              <div
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 8,
                  padding: "6px 14px",
                  borderRadius: 999,
                  background: "rgba(244, 63, 94, 0.15)",
                  border: "1px solid rgba(244, 63, 94, 0.4)",
                  color: "#fb7185",
                  fontSize: 12,
                  fontWeight: 700,
                  marginBottom: 16,
                }}
              >
                <XCircle size={16} /> INVALID OR NOT FOUND
              </div>
              <p style={{ fontSize: 14, opacity: 0.8 }}>
                {data?.detail || "No valid LearnIsphere certificate matches this verification ID."}
              </p>
            </div>
          )}

          <div style={{ marginTop: 28, paddingTop: 20, borderTop: "1px solid rgba(255,255,255,0.1)" }}>
            <button type="button" className="button secondary" onClick={() => navigate("/")}>
              Return to LearnIsphere
            </button>
          </div>
        </div>
      </section>
    </main>
  );
}
