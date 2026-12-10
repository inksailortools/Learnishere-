"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Building,
  Check,
  CheckCircle2,
  Clock,
  CreditCard,
  Globe,
  Image as ImageIcon,
  Mail,
  Palette,
  Power,
  RefreshCw,
  Save,
  Share2,
  ShieldAlert,
  Sliders,
  Upload,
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

async function api<T>(path: string, init?: RequestInit): Promise<T> {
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
  if (!res.ok) throw new Error(data.detail || "Settings request failed.");
  return data;
}

export type PlatformSettingsData = {
  institute_name: string;
  website_name: string;
  logo_url: string;
  dark_logo_url: string;
  favicon_url: string;
  primary_email: string;
  support_email: string;
  contact_phone: string;
  alternate_phone: string;
  address: string;
  city: string;
  state: string;
  country: string;
  postal_code: string;
  timezone: string;
  default_language: string;
  website_description: string;
  // Branding
  primary_brand_color: string;
  secondary_brand_color: string;
  footer_text: string;
  copyright_text: string;
  default_seo_title: string;
  default_seo_description: string;
  og_image_url: string;
  // Invoicing
  default_currency: string;
  currency_symbol: string;
  tax_enabled: boolean;
  gst_number: string;
  business_legal_name: string;
  business_address: string;
  invoice_prefix: string;
  invoice_footer_text: string;
  default_tax_rate: string;
  // Email
  sender_name: string;
  sender_email: string;
  support_email_recipient: string;
  student_welcome_email: boolean;
  course_completion_email: boolean;
  payment_receipt_email: boolean;
  marketing_emails_enabled: boolean;
  // Social
  facebook_url: string;
  instagram_url: string;
  linkedin_url: string;
  youtube_url: string;
  twitter_x_url: string;
  whatsapp_number: string;
  github_url: string;
  // Platform
  maintenance_mode: boolean;
  maintenance_message: string;
  student_registration_enabled: boolean;
  instructor_registration_enabled: boolean;
  course_reviews_enabled: boolean;
  public_catalogue_enabled: boolean;
  updated_at?: string;
};

export type SettingsAuditLogItem = {
  id: number;
  section: string;
  actor: string;
  changes: Record<string, unknown>;
  created_at: string;
};

export function AdminSettingsPage() {
  const [settings, setSettings] = useState<PlatformSettingsData | null>(null);
  const [auditLogs, setAuditLogs] = useState<SettingsAuditLogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingSection, setSavingSection] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");
  const [activeTab, setActiveTab] = useState<"profile" | "branding" | "invoicing" | "email" | "social" | "platform">("profile");

  const [uploadingAsset, setUploadingAsset] = useState<string | null>(null);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    setErrorMsg("");
    try {
      const res = await api<{ settings: PlatformSettingsData; audit_logs: SettingsAuditLogItem[] }>("admin/settings/");
      setSettings(res.settings);
      setAuditLogs(res.audit_logs || []);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to load platform settings.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  const triggerToast = (msg: string) => {
    setSuccessMsg(msg);
    setTimeout(() => setSuccessMsg(""), 3500);
  };

  const handleSaveSection = async (section: string) => {
    if (!settings) return;
    setSavingSection(section);
    setErrorMsg("");
    try {
      const res = await api<{ message: string; settings: PlatformSettingsData }>(`admin/settings/${section}/`, {
        method: "PATCH",
        body: JSON.stringify(settings),
      });
      setSettings(res.settings);
      triggerToast(res.message);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : `Failed to save ${section} settings.`);
    } finally {
      setSavingSection(null);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>, targetField: "logo_url" | "dark_logo_url" | "favicon_url" | "og_image_url") => {
    const file = e.target.files?.[0];
    if (!file || !settings) return;

    setUploadingAsset(targetField);
    const formData = new FormData();
    formData.append("file", file);

    try {
      const res = await api<{ url: string; message: string }>("admin/settings/upload-asset/", {
        method: "POST",
        body: formData,
      });
      setSettings({ ...settings, [targetField]: res.url });
      triggerToast(`${file.name} uploaded successfully.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "File upload failed.");
    } finally {
      setUploadingAsset(null);
    }
  };

  if (loading || !settings) {
    return (
      <div className="rounded-3xl border border-white/10 bg-white/[0.02] p-16 text-center">
        <RefreshCw size={28} className="mx-auto animate-spin text-cyan-400" />
        <p className="mt-3 text-xs text-white/50">Loading platform settings & institute defaults...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Toast */}
      {successMsg && (
        <div className="fixed bottom-6 right-6 z-50 flex items-center gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-950/90 px-5 py-3 text-sm font-semibold text-emerald-200 shadow-2xl backdrop-blur-md animate-in fade-in slide-in-from-bottom-3">
          <CheckCircle2 size={18} className="text-emerald-400" />
          {successMsg}
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <span className="grid size-10 place-items-center rounded-2xl bg-cyan-500/10 text-cyan-400 border border-cyan-500/20">
            <Sliders size={20} />
          </span>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-white">General Settings</h1>
            <p className="text-xs text-white/50">Control institute profile, branding, taxation, notifications, and platform governance.</p>
          </div>
        </div>

        <button
          onClick={loadSettings}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2 text-xs font-semibold text-white/70 hover:bg-white/[0.08] hover:text-white transition disabled:opacity-50"
        >
          <RefreshCw size={13} className={loading ? "animate-spin" : ""} />
          Refresh
        </button>
      </div>

      {/* Error notification */}
      {errorMsg && (
        <div className="flex items-center gap-3 rounded-2xl border border-rose-500/20 bg-rose-500/10 p-4 text-xs font-semibold text-rose-300">
          <AlertTriangle size={16} className="shrink-0 text-rose-400" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-white/10 pb-3">
        {[
          { id: "profile", label: "Institute Profile", icon: Building },
          { id: "branding", label: "Branding & Appearance", icon: Palette },
          { id: "invoicing", label: "Payments & Invoicing", icon: CreditCard },
          { id: "email", label: "Email & Notifications", icon: Mail },
          { id: "social", label: "Social Media Links", icon: Share2 },
          { id: "platform", label: "Platform Governance", icon: Power },
        ].map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as typeof activeTab)}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition ${
                isActive
                  ? "bg-cyan-500/10 text-cyan-400 border border-cyan-500/20"
                  : "text-white/50 hover:bg-white/[0.04] hover:text-white"
              }`}
            >
              <Icon size={14} />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* SECTION 1: Institute Profile */}
      {activeTab === "profile" && (
        <div className="rounded-3xl border border-white/10 bg-white/[0.02] p-6 space-y-6">
          <div className="flex items-center justify-between border-b border-white/10 pb-4">
            <div>
              <h2 className="text-base font-bold text-white">Institute Profile & Contacts</h2>
              <p className="text-xs text-white/40">Basic institute details used across email headers, certificates, and invoices.</p>
            </div>
            <button
              onClick={() => handleSaveSection("profile")}
              disabled={savingSection === "profile"}
              className="inline-flex items-center gap-2 rounded-xl bg-cyan-400 px-4 py-2 text-xs font-bold text-black hover:bg-cyan-300 transition disabled:opacity-50"
            >
              {savingSection === "profile" ? <RefreshCw size={13} className="animate-spin" /> : <Save size={13} />}
              Save Profile
            </button>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="text-[11px] font-bold uppercase tracking-wider text-white/50">Institute Name</label>
              <input
                type="text"
                value={settings.institute_name}
                onChange={(e) => setSettings({ ...settings, institute_name: e.target.value })}
                className="mt-1 w-full rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs text-white focus:border-cyan-400 focus:outline-none"
              />
            </div>
            <div>
              <label className="text-[11px] font-bold uppercase tracking-wider text-white/50">Website Public Title</label>
              <input
                type="text"
                value={settings.website_name}
                onChange={(e) => setSettings({ ...settings, website_name: e.target.value })}
                className="mt-1 w-full rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs text-white focus:border-cyan-400 focus:outline-none"
              />
            </div>

            <div>
              <label className="text-[11px] font-bold uppercase tracking-wider text-white/50">Primary Contact Email</label>
              <input
                type="email"
                value={settings.primary_email}
                onChange={(e) => setSettings({ ...settings, primary_email: e.target.value })}
                className="mt-1 w-full rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs text-white focus:border-cyan-400 focus:outline-none"
              />
            </div>
            <div>
              <label className="text-[11px] font-bold uppercase tracking-wider text-white/50">Support Email</label>
              <input
                type="email"
                value={settings.support_email}
                onChange={(e) => setSettings({ ...settings, support_email: e.target.value })}
                className="mt-1 w-full rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs text-white focus:border-cyan-400 focus:outline-none"
              />
            </div>

            <div>
              <label className="text-[11px] font-bold uppercase tracking-wider text-white/50">Primary Phone</label>
              <input
                type="text"
                value={settings.contact_phone}
                onChange={(e) => setSettings({ ...settings, contact_phone: e.target.value })}
                className="mt-1 w-full rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs text-white focus:border-cyan-400 focus:outline-none"
              />
            </div>
            <div>
              <label className="text-[11px] font-bold uppercase tracking-wider text-white/50">Alternate Phone</label>
              <input
                type="text"
                value={settings.alternate_phone}
                onChange={(e) => setSettings({ ...settings, alternate_phone: e.target.value })}
                className="mt-1 w-full rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs text-white focus:border-cyan-400 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="text-[11px] font-bold uppercase tracking-wider text-white/50">Street Address</label>
              <input
                type="text"
                value={settings.address}
                onChange={(e) => setSettings({ ...settings, address: e.target.value })}
                className="mt-1 w-full rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs text-white focus:border-cyan-400 focus:outline-none"
              />
            </div>

            <div>
              <label className="text-[11px] font-bold uppercase tracking-wider text-white/50">City</label>
              <input
                type="text"
                value={settings.city}
                onChange={(e) => setSettings({ ...settings, city: e.target.value })}
                className="mt-1 w-full rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs text-white focus:border-cyan-400 focus:outline-none"
              />
            </div>
            <div>
              <label className="text-[11px] font-bold uppercase tracking-wider text-white/50">State & Postal Code</label>
              <div className="grid grid-cols-2 gap-2 mt-1">
                <input
                  type="text"
                  placeholder="State"
                  value={settings.state}
                  onChange={(e) => setSettings({ ...settings, state: e.target.value })}
                  className="rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs text-white focus:border-cyan-400 focus:outline-none"
                />
                <input
                  type="text"
                  placeholder="Postal Code"
                  value={settings.postal_code}
                  onChange={(e) => setSettings({ ...settings, postal_code: e.target.value })}
                  className="rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs text-white focus:border-cyan-400 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="text-[11px] font-bold uppercase tracking-wider text-white/50">Timezone</label>
              <select
                value={settings.timezone}
                onChange={(e) => setSettings({ ...settings, timezone: e.target.value })}
                className="mt-1 w-full rounded-xl border border-white/10 bg-[#0d131f] p-3 text-xs text-white focus:border-cyan-400 focus:outline-none"
              >
                <option value="Asia/Kolkata">Asia/Kolkata (IST +5:30)</option>
                <option value="UTC">UTC (GMT)</option>
                <option value="America/New_York">America/New_York (EST)</option>
                <option value="Europe/London">Europe/London (GMT/BST)</option>
                <option value="Asia/Singapore">Asia/Singapore (SGT)</option>
              </select>
            </div>
            <div>
              <label className="text-[11px] font-bold uppercase tracking-wider text-white/50">Default Platform Language</label>
              <input
                type="text"
                value={settings.default_language}
                onChange={(e) => setSettings({ ...settings, default_language: e.target.value })}
                className="mt-1 w-full rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs text-white focus:border-cyan-400 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="text-[11px] font-bold uppercase tracking-wider text-white/50">Institute Description</label>
              <textarea
                rows={3}
                value={settings.website_description}
                onChange={(e) => setSettings({ ...settings, website_description: e.target.value })}
                className="mt-1 w-full rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs text-white focus:border-cyan-400 focus:outline-none"
              />
            </div>
          </div>
        </div>
      )}

      {/* SECTION 2: Branding & Appearance */}
      {activeTab === "branding" && (
        <div className="rounded-3xl border border-white/10 bg-white/[0.02] p-6 space-y-6">
          <div className="flex items-center justify-between border-b border-white/10 pb-4">
            <div>
              <h2 className="text-base font-bold text-white">Branding, Logos & SEO</h2>
              <p className="text-xs text-white/40">Visual identity assets, colors, and global metadata.</p>
            </div>
            <button
              onClick={() => handleSaveSection("branding")}
              disabled={savingSection === "branding"}
              className="inline-flex items-center gap-2 rounded-xl bg-cyan-400 px-4 py-2 text-xs font-bold text-black hover:bg-cyan-300 transition disabled:opacity-50"
            >
              {savingSection === "branding" ? <RefreshCw size={13} className="animate-spin" /> : <Save size={13} />}
              Save Branding
            </button>
          </div>

          <div className="grid gap-6 sm:grid-cols-2">
            {/* Color Picks */}
            <div>
              <label className="text-[11px] font-bold uppercase tracking-wider text-white/50">Primary Brand Color</label>
              <div className="mt-1 flex items-center gap-3">
                <input
                  type="color"
                  value={settings.primary_brand_color}
                  onChange={(e) => setSettings({ ...settings, primary_brand_color: e.target.value })}
                  className="size-10 cursor-pointer rounded-xl border-0 bg-transparent p-0"
                />
                <input
                  type="text"
                  value={settings.primary_brand_color}
                  onChange={(e) => setSettings({ ...settings, primary_brand_color: e.target.value })}
                  className="flex-1 rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs text-white focus:border-cyan-400 focus:outline-none font-mono"
                />
              </div>
            </div>

            <div>
              <label className="text-[11px] font-bold uppercase tracking-wider text-white/50">Secondary Brand Color</label>
              <div className="mt-1 flex items-center gap-3">
                <input
                  type="color"
                  value={settings.secondary_brand_color}
                  onChange={(e) => setSettings({ ...settings, secondary_brand_color: e.target.value })}
                  className="size-10 cursor-pointer rounded-xl border-0 bg-transparent p-0"
                />
                <input
                  type="text"
                  value={settings.secondary_brand_color}
                  onChange={(e) => setSettings({ ...settings, secondary_brand_color: e.target.value })}
                  className="flex-1 rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs text-white focus:border-cyan-400 focus:outline-none font-mono"
                />
              </div>
            </div>

            {/* Logo Uploads */}
            <div>
              <label className="text-[11px] font-bold uppercase tracking-wider text-white/50">Primary Logo (Light / Navbar)</label>
              <div className="mt-1 flex gap-2">
                <input
                  type="text"
                  placeholder="https://.../logo.png"
                  value={settings.logo_url}
                  onChange={(e) => setSettings({ ...settings, logo_url: e.target.value })}
                  className="flex-1 rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs text-white focus:border-cyan-400 focus:outline-none"
                />
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.05] px-3.5 py-2 text-xs font-semibold text-white hover:bg-white/10">
                  <Upload size={13} /> Upload
                  <input type="file" accept="image/*" onChange={(e) => handleFileUpload(e, "logo_url")} className="hidden" />
                </label>
              </div>
              {uploadingAsset === "logo_url" && <p className="text-[10px] text-cyan-400 mt-1">Uploading logo asset...</p>}
            </div>

            <div>
              <label className="text-[11px] font-bold uppercase tracking-wider text-white/50">Favicon</label>
              <div className="mt-1 flex gap-2">
                <input
                  type="text"
                  placeholder="https://.../favicon.ico"
                  value={settings.favicon_url}
                  onChange={(e) => setSettings({ ...settings, favicon_url: e.target.value })}
                  className="flex-1 rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs text-white focus:border-cyan-400 focus:outline-none"
                />
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.05] px-3.5 py-2 text-xs font-semibold text-white hover:bg-white/10">
                  <Upload size={13} /> Upload
                  <input type="file" accept="image/*,.ico" onChange={(e) => handleFileUpload(e, "favicon_url")} className="hidden" />
                </label>
              </div>
              {uploadingAsset === "favicon_url" && <p className="text-[10px] text-cyan-400 mt-1">Uploading favicon...</p>}
            </div>

            <div className="sm:col-span-2">
              <label className="text-[11px] font-bold uppercase tracking-wider text-white/50">Website Footer Text</label>
              <textarea
                rows={2}
                value={settings.footer_text}
                onChange={(e) => setSettings({ ...settings, footer_text: e.target.value })}
                className="mt-1 w-full rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs text-white focus:border-cyan-400 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="text-[11px] font-bold uppercase tracking-wider text-white/50">Copyright Notice</label>
              <input
                type="text"
                value={settings.copyright_text}
                onChange={(e) => setSettings({ ...settings, copyright_text: e.target.value })}
                className="mt-1 w-full rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs text-white focus:border-cyan-400 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="text-[11px] font-bold uppercase tracking-wider text-white/50">Default SEO Meta Title</label>
              <input
                type="text"
                value={settings.default_seo_title}
                onChange={(e) => setSettings({ ...settings, default_seo_title: e.target.value })}
                className="mt-1 w-full rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs text-white focus:border-cyan-400 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="text-[11px] font-bold uppercase tracking-wider text-white/50">Default SEO Meta Description</label>
              <textarea
                rows={2}
                value={settings.default_seo_description}
                onChange={(e) => setSettings({ ...settings, default_seo_description: e.target.value })}
                className="mt-1 w-full rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs text-white focus:border-cyan-400 focus:outline-none"
              />
            </div>
          </div>
        </div>
      )}

      {/* SECTION 3: Payments & Invoicing */}
      {activeTab === "invoicing" && (
        <div className="rounded-3xl border border-white/10 bg-white/[0.02] p-6 space-y-6">
          <div className="flex items-center justify-between border-b border-white/10 pb-4">
            <div>
              <h2 className="text-base font-bold text-white">Payment, Tax & Invoicing Rules</h2>
              <p className="text-xs text-white/40">Legal entity registration, invoice prefixing, and tax collection rates.</p>
            </div>
            <button
              onClick={() => handleSaveSection("invoicing")}
              disabled={savingSection === "invoicing"}
              className="inline-flex items-center gap-2 rounded-xl bg-cyan-400 px-4 py-2 text-xs font-bold text-black hover:bg-cyan-300 transition disabled:opacity-50"
            >
              {savingSection === "invoicing" ? <RefreshCw size={13} className="animate-spin" /> : <Save size={13} />}
              Save Invoicing
            </button>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="text-[11px] font-bold uppercase tracking-wider text-white/50">Default Currency</label>
              <input
                type="text"
                value={settings.default_currency}
                onChange={(e) => setSettings({ ...settings, default_currency: e.target.value.toUpperCase() })}
                className="mt-1 w-full rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs text-white focus:border-cyan-400 focus:outline-none font-mono"
              />
            </div>
            <div>
              <label className="text-[11px] font-bold uppercase tracking-wider text-white/50">Currency Symbol</label>
              <input
                type="text"
                value={settings.currency_symbol}
                onChange={(e) => setSettings({ ...settings, currency_symbol: e.target.value })}
                className="mt-1 w-full rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs text-white focus:border-cyan-400 focus:outline-none"
              />
            </div>

            <div>
              <label className="text-[11px] font-bold uppercase tracking-wider text-white/50">Default GST/Tax Rate (%)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                max="100"
                value={settings.default_tax_rate}
                onChange={(e) => setSettings({ ...settings, default_tax_rate: e.target.value })}
                className="mt-1 w-full rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs text-white focus:border-cyan-400 focus:outline-none"
              />
            </div>
            <div>
              <label className="text-[11px] font-bold uppercase tracking-wider text-white/50">GST Identification Number (GSTIN)</label>
              <input
                type="text"
                placeholder="29ABCDE1234F1Z5"
                value={settings.gst_number}
                onChange={(e) => setSettings({ ...settings, gst_number: e.target.value.toUpperCase() })}
                className="mt-1 w-full rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs text-white focus:border-cyan-400 focus:outline-none font-mono"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="text-[11px] font-bold uppercase tracking-wider text-white/50">Registered Legal Entity Name</label>
              <input
                type="text"
                value={settings.business_legal_name}
                onChange={(e) => setSettings({ ...settings, business_legal_name: e.target.value })}
                className="mt-1 w-full rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs text-white focus:border-cyan-400 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="text-[11px] font-bold uppercase tracking-wider text-white/50">Registered Business Billing Address</label>
              <textarea
                rows={2}
                value={settings.business_address}
                onChange={(e) => setSettings({ ...settings, business_address: e.target.value })}
                className="mt-1 w-full rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs text-white focus:border-cyan-400 focus:outline-none"
              />
            </div>

            <div>
              <label className="text-[11px] font-bold uppercase tracking-wider text-white/50">Invoice Number Prefix</label>
              <input
                type="text"
                value={settings.invoice_prefix}
                onChange={(e) => setSettings({ ...settings, invoice_prefix: e.target.value })}
                className="mt-1 w-full rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs text-white focus:border-cyan-400 focus:outline-none font-mono"
              />
            </div>

            <div className="flex items-center gap-3 pt-6">
              <label className="flex items-center gap-2 text-xs text-white cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.tax_enabled}
                  onChange={(e) => setSettings({ ...settings, tax_enabled: e.target.checked })}
                  className="size-4 rounded border-white/20 bg-black/40 text-cyan-400 focus:ring-0"
                />
                <span>Enable automatic tax calculation at checkout</span>
              </label>
            </div>
          </div>
        </div>
      )}

      {/* SECTION 4: Email & Notifications */}
      {activeTab === "email" && (
        <div className="rounded-3xl border border-white/10 bg-white/[0.02] p-6 space-y-6">
          <div className="flex items-center justify-between border-b border-white/10 pb-4">
            <div>
              <h2 className="text-base font-bold text-white">System Email Delivery Defaults</h2>
              <p className="text-xs text-white/40">Sender headers and default triggered transactional notifications.</p>
            </div>
            <button
              onClick={() => handleSaveSection("email")}
              disabled={savingSection === "email"}
              className="inline-flex items-center gap-2 rounded-xl bg-cyan-400 px-4 py-2 text-xs font-bold text-black hover:bg-cyan-300 transition disabled:opacity-50"
            >
              {savingSection === "email" ? <RefreshCw size={13} className="animate-spin" /> : <Save size={13} />}
              Save Email Settings
            </button>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="text-[11px] font-bold uppercase tracking-wider text-white/50">System Sender Display Name</label>
              <input
                type="text"
                value={settings.sender_name}
                onChange={(e) => setSettings({ ...settings, sender_name: e.target.value })}
                className="mt-1 w-full rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs text-white focus:border-cyan-400 focus:outline-none"
              />
            </div>

            <div>
              <label className="text-[11px] font-bold uppercase tracking-wider text-white/50">Outgoing Sender Email (From)</label>
              <input
                type="email"
                value={settings.sender_email}
                onChange={(e) => setSettings({ ...settings, sender_email: e.target.value })}
                className="mt-1 w-full rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs text-white focus:border-cyan-400 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="text-[11px] font-bold uppercase tracking-wider text-white/50">Admin Escalation Recipient</label>
              <input
                type="email"
                value={settings.support_email_recipient}
                onChange={(e) => setSettings({ ...settings, support_email_recipient: e.target.value })}
                className="mt-1 w-full rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs text-white focus:border-cyan-400 focus:outline-none"
              />
            </div>

            {/* Email automation toggles */}
            <div className="sm:col-span-2 space-y-3 pt-3">
              <h4 className="text-xs font-bold uppercase tracking-wider text-white/40">Transactional Automation Toggles</h4>

              <label className="flex items-center gap-2.5 text-xs text-white cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.student_welcome_email}
                  onChange={(e) => setSettings({ ...settings, student_welcome_email: e.target.checked })}
                  className="size-4 rounded border-white/20 bg-black/40 text-cyan-400 focus:ring-0"
                />
                <span>Send automated onboarding email upon student registration</span>
              </label>

              <label className="flex items-center gap-2.5 text-xs text-white cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.payment_receipt_email}
                  onChange={(e) => setSettings({ ...settings, payment_receipt_email: e.target.checked })}
                  className="size-4 rounded border-white/20 bg-black/40 text-cyan-400 focus:ring-0"
                />
                <span>Dispatch digital GST invoice PDF receipt immediately upon order completion</span>
              </label>

              <label className="flex items-center gap-2.5 text-xs text-white cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.course_completion_email}
                  onChange={(e) => setSettings({ ...settings, course_completion_email: e.target.checked })}
                  className="size-4 rounded border-white/20 bg-black/40 text-cyan-400 focus:ring-0"
                />
                <span>Send certificate credential notice when learner achieves 100% course completion</span>
              </label>
            </div>
          </div>
        </div>
      )}

      {/* SECTION 5: Social Media */}
      {activeTab === "social" && (
        <div className="rounded-3xl border border-white/10 bg-white/[0.02] p-6 space-y-6">
          <div className="flex items-center justify-between border-b border-white/10 pb-4">
            <div>
              <h2 className="text-base font-bold text-white">Social Media Profiles</h2>
              <p className="text-xs text-white/40">Links surfaced dynamically on the public footer, contact page, and email signatures.</p>
            </div>
            <button
              onClick={() => handleSaveSection("social")}
              disabled={savingSection === "social"}
              className="inline-flex items-center gap-2 rounded-xl bg-cyan-400 px-4 py-2 text-xs font-bold text-black hover:bg-cyan-300 transition disabled:opacity-50"
            >
              {savingSection === "social" ? <RefreshCw size={13} className="animate-spin" /> : <Save size={13} />}
              Save Social Links
            </button>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="text-[11px] font-bold uppercase tracking-wider text-white/50">LinkedIn URL</label>
              <input
                type="url"
                value={settings.linkedin_url}
                onChange={(e) => setSettings({ ...settings, linkedin_url: e.target.value })}
                className="mt-1 w-full rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs text-white focus:border-cyan-400 focus:outline-none"
              />
            </div>
            <div>
              <label className="text-[11px] font-bold uppercase tracking-wider text-white/50">YouTube Channel URL</label>
              <input
                type="url"
                value={settings.youtube_url}
                onChange={(e) => setSettings({ ...settings, youtube_url: e.target.value })}
                className="mt-1 w-full rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs text-white focus:border-cyan-400 focus:outline-none"
              />
            </div>

            <div>
              <label className="text-[11px] font-bold uppercase tracking-wider text-white/50">Twitter / X URL</label>
              <input
                type="url"
                value={settings.twitter_x_url}
                onChange={(e) => setSettings({ ...settings, twitter_x_url: e.target.value })}
                className="mt-1 w-full rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs text-white focus:border-cyan-400 focus:outline-none"
              />
            </div>
            <div>
              <label className="text-[11px] font-bold uppercase tracking-wider text-white/50">Instagram Profile URL</label>
              <input
                type="url"
                value={settings.instagram_url}
                onChange={(e) => setSettings({ ...settings, instagram_url: e.target.value })}
                className="mt-1 w-full rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs text-white focus:border-cyan-400 focus:outline-none"
              />
            </div>

            <div>
              <label className="text-[11px] font-bold uppercase tracking-wider text-white/50">WhatsApp Official Business Number</label>
              <input
                type="text"
                placeholder="+919876543210"
                value={settings.whatsapp_number}
                onChange={(e) => setSettings({ ...settings, whatsapp_number: e.target.value })}
                className="mt-1 w-full rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs text-white focus:border-cyan-400 focus:outline-none"
              />
            </div>
            <div>
              <label className="text-[11px] font-bold uppercase tracking-wider text-white/50">GitHub Organization URL</label>
              <input
                type="url"
                value={settings.github_url}
                onChange={(e) => setSettings({ ...settings, github_url: e.target.value })}
                className="mt-1 w-full rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs text-white focus:border-cyan-400 focus:outline-none"
              />
            </div>
          </div>
        </div>
      )}

      {/* SECTION 6: Platform Governance & Maintenance */}
      {activeTab === "platform" && (
        <div className="rounded-3xl border border-white/10 bg-white/[0.02] p-6 space-y-6">
          <div className="flex items-center justify-between border-b border-white/10 pb-4">
            <div>
              <h2 className="text-base font-bold text-white">Platform Governance & Maintenance</h2>
              <p className="text-xs text-white/40">High-level access controls and scheduled downtime management.</p>
            </div>
            <button
              onClick={() => handleSaveSection("platform")}
              disabled={savingSection === "platform"}
              className="inline-flex items-center gap-2 rounded-xl bg-cyan-400 px-4 py-2 text-xs font-bold text-black hover:bg-cyan-300 transition disabled:opacity-50"
            >
              {savingSection === "platform" ? <RefreshCw size={13} className="animate-spin" /> : <Save size={13} />}
              Save Governance
            </button>
          </div>

          <div className="space-y-4">
            {/* Maintenance Mode Callout */}
            <div className={`rounded-2xl border p-4 transition ${
              settings.maintenance_mode
                ? "border-rose-500/30 bg-rose-950/20"
                : "border-white/10 bg-white/[0.01]"
            }`}>
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-xs font-bold text-white flex items-center gap-2">
                    <ShieldAlert size={15} className={settings.maintenance_mode ? "text-rose-400" : "text-white/40"} />
                    Maintenance Mode
                  </h4>
                  <p className="text-[11px] text-white/50 mt-0.5">
                    When active, public visitors see the scheduled maintenance banner. Administrators retain full access.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={settings.maintenance_mode}
                  onChange={(e) => setSettings({ ...settings, maintenance_mode: e.target.checked })}
                  className="size-5 rounded border-white/20 bg-black/40 text-rose-500 focus:ring-0 cursor-pointer"
                />
              </div>

              {settings.maintenance_mode && (
                <div className="mt-3">
                  <label className="text-[11px] font-bold uppercase tracking-wider text-rose-300">Public Maintenance Message</label>
                  <textarea
                    rows={2}
                    value={settings.maintenance_message}
                    onChange={(e) => setSettings({ ...settings, maintenance_message: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-rose-500/20 bg-black/40 p-3 text-xs text-white focus:border-rose-400 focus:outline-none"
                  />
                </div>
              )}
            </div>

            {/* Other governance flags */}
            <div className="grid gap-3 sm:grid-cols-2 pt-2">
              <label className="flex items-center gap-2.5 rounded-xl border border-white/5 bg-white/[0.01] p-3 text-xs text-white cursor-pointer hover:bg-white/[0.03]">
                <input
                  type="checkbox"
                  checked={settings.student_registration_enabled}
                  onChange={(e) => setSettings({ ...settings, student_registration_enabled: e.target.checked })}
                  className="size-4 rounded border-white/20 bg-black/40 text-cyan-400 focus:ring-0"
                />
                <span>Allow new student registrations</span>
              </label>

              <label className="flex items-center gap-2.5 rounded-xl border border-white/5 bg-white/[0.01] p-3 text-xs text-white cursor-pointer hover:bg-white/[0.03]">
                <input
                  type="checkbox"
                  checked={settings.instructor_registration_enabled}
                  onChange={(e) => setSettings({ ...settings, instructor_registration_enabled: e.target.checked })}
                  className="size-4 rounded border-white/20 bg-black/40 text-cyan-400 focus:ring-0"
                />
                <span>Allow instructor applications & signups</span>
              </label>

              <label className="flex items-center gap-2.5 rounded-xl border border-white/5 bg-white/[0.01] p-3 text-xs text-white cursor-pointer hover:bg-white/[0.03]">
                <input
                  type="checkbox"
                  checked={settings.course_reviews_enabled}
                  onChange={(e) => setSettings({ ...settings, course_reviews_enabled: e.target.checked })}
                  className="size-4 rounded border-white/20 bg-black/40 text-cyan-400 focus:ring-0"
                />
                <span>Enable public course reviews & ratings</span>
              </label>

              <label className="flex items-center gap-2.5 rounded-xl border border-white/5 bg-white/[0.01] p-3 text-xs text-white cursor-pointer hover:bg-white/[0.03]">
                <input
                  type="checkbox"
                  checked={settings.public_catalogue_enabled}
                  onChange={(e) => setSettings({ ...settings, public_catalogue_enabled: e.target.checked })}
                  className="size-4 rounded border-white/20 bg-black/40 text-cyan-400 focus:ring-0"
                />
                <span>Public course catalogue browsing enabled</span>
              </label>
            </div>
          </div>
        </div>
      )}

      {/* Settings Audit Log */}
      {auditLogs.length > 0 && (
        <div className="rounded-3xl border border-white/10 bg-white/[0.02] p-6">
          <div className="flex items-center gap-2 border-b border-white/5 pb-3">
            <Clock size={16} className="text-white/40" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-white/50">Recent Platform Settings Audit History</h3>
          </div>
          <div className="mt-3 max-h-48 overflow-y-auto divide-y divide-white/5 text-xs">
            {auditLogs.map((log) => (
              <div key={log.id} className="py-2.5 flex items-center justify-between text-white/70">
                <div>
                  <span className="font-bold text-cyan-400 capitalize">{log.section} settings</span>
                  <span className="text-white/40"> modified by </span>
                  <span className="text-white font-medium">{log.actor}</span>
                </div>
                <span className="text-[10px] text-white/35">{new Date(log.created_at).toLocaleString()}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
