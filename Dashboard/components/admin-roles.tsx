"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Edit3,
  Layers,
  Lock,
  Plus,
  RefreshCw,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
  Users,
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
  if (!res.ok) throw new Error(data.detail || "Role management request failed.");
  return data;
}

export type PermissionItem = {
  code: string;
  name: string;
  description: string;
};

export type RoleRecord = {
  id: number;
  name: string;
  slug: string;
  description: string;
  is_system_role: boolean;
  is_active: boolean;
  permissions: string[];
  permissions_count: number;
  user_count: number;
  created_at: string;
  updated_at: string;
  assigned_users?: Array<{
    id: number;
    email: string;
    full_name: string;
    role: string;
    date_joined: string;
  }>;
};

export function AdminRolesPage() {
  const [roles, setRoles] = useState<RoleRecord[]>([]);
  const [modules, setModules] = useState<Record<string, PermissionItem[]>>({});
  const [totalPerms, setTotalPerms] = useState(0);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  const [activeTab, setActiveTab] = useState<"roles" | "matrix" | "assign">("roles");
  const [selectedRole, setSelectedRole] = useState<RoleRecord | null>(null);
  const [stagedPermissions, setStagedPermissions] = useState<string[]>([]);
  const [hasUnsavedPerms, setHasUnsavedPerms] = useState(false);
  const [savingMatrix, setSavingMatrix] = useState(false);

  // Search
  const [permSearch, setPermSearch] = useState("");

  // Create Role Modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newRoleName, setNewRoleName] = useState("");
  const [newRoleDesc, setNewRoleDesc] = useState("");
  const [templateSlug, setTemplateSlug] = useState("");
  const [creatingRole, setCreatingRole] = useState(false);

  // Assign Role State
  const [allStudents, setAllStudents] = useState<Array<{ id: number; email: string; full_name: string; custom_role?: string }>>([]);
  const [assignUserSearch, setAssignUserSearch] = useState("");
  const [selectedUserToAssign, setSelectedUserToAssign] = useState<number | null>(null);
  const [assignRoleTargetId, setAssignRoleTargetId] = useState<string>("");
  const [assigningRole, setAssigningRole] = useState(false);

  // View Assigned Users Modal
  const [viewingAssignedRole, setViewingAssignedRole] = useState<RoleRecord | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setErrorMsg("");
    try {
      const [permRes, rolesRes] = await Promise.all([
        api<{ modules: Record<string, PermissionItem[]>; total_permissions: number }>("admin/roles/permissions/"),
        api<{ results: RoleRecord[] }>("admin/roles/"),
      ]);
      setModules(permRes.modules || {});
      setTotalPerms(permRes.total_permissions || 0);
      setRoles(rolesRes.results || []);

      if (rolesRes.results && rolesRes.results.length > 0) {
        const first = rolesRes.results[0];
        setSelectedRole(first);
        setStagedPermissions(first.permissions || []);
        setHasUnsavedPerms(false);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to load roles and permissions.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Load students for assignment tab
  useEffect(() => {
    api<{ results: Array<{ id: number; email: string; full_name: string; custom_role?: string }> }>("admin/students/")
      .then((r) => setAllStudents(r.results || []))
      .catch(() => {});
  }, []);

  const triggerToast = (msg: string) => {
    setSuccessMsg(msg);
    setTimeout(() => setSuccessMsg(""), 3500);
  };

  const handleSelectRoleForMatrix = (role: RoleRecord) => {
    if (hasUnsavedPerms && !confirm("You have unsaved permission changes. Switch role anyway?")) {
      return;
    }
    setSelectedRole(role);
    setStagedPermissions(role.permissions || []);
    setHasUnsavedPerms(false);
  };

  const togglePermission = (code: string) => {
    if (!selectedRole) return;
    if (selectedRole.is_system_role && selectedRole.slug === "super-admin") {
      triggerToast("Super Admin always possesses all permissions.");
      return;
    }

    setStagedPermissions((prev) => {
      const next = prev.includes(code) ? prev.filter((p) => p !== code) : [...prev, code];
      setHasUnsavedPerms(true);
      return next;
    });
  };

  const toggleModuleAll = (moduleName: string, selectAll: boolean) => {
    if (!selectedRole || !modules[moduleName]) return;
    const codes = modules[moduleName].map((p) => p.code);
    setStagedPermissions((prev) => {
      let next = [...prev];
      if (selectAll) {
        for (const c of codes) {
          if (!next.includes(c)) next.push(c);
        }
      } else {
        next = next.filter((c) => !codes.includes(c));
      }
      setHasUnsavedPerms(true);
      return next;
    });
  };

  const savePermissionsMatrix = async () => {
    if (!selectedRole) return;
    setSavingMatrix(true);
    try {
      const res = await api<{ role: RoleRecord }>(`admin/roles/${selectedRole.id}/`, {
        method: "PATCH",
        body: JSON.stringify({ permissions: stagedPermissions }),
      });
      triggerToast(`Permissions for '${selectedRole.name}' saved successfully.`);
      setHasUnsavedPerms(false);
      setSelectedRole(res.role);
      setRoles((prev) => prev.map((r) => (r.id === res.role.id ? res.role : r)));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to update permissions.");
    } finally {
      setSavingMatrix(false);
    }
  };

  const handleCreateRole = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingRole(true);
    setErrorMsg("");

    let initialPerms: string[] = [];
    if (templateSlug) {
      const tpl = roles.find((r) => r.slug === templateSlug);
      if (tpl) initialPerms = tpl.permissions;
    }

    try {
      const res = await api<{ role: RoleRecord }>("admin/roles/", {
        method: "POST",
        body: JSON.stringify({
          name: newRoleName.trim(),
          description: newRoleDesc.trim(),
          permissions: initialPerms,
        }),
      });
      triggerToast(`Role '${res.role.name}' created successfully.`);
      setShowCreateModal(false);
      setNewRoleName("");
      setNewRoleDesc("");
      setTemplateSlug("");
      loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to create role.");
    } finally {
      setCreatingRole(false);
    }
  };

  const handleDuplicate = async (role: RoleRecord) => {
    try {
      const res = await api<{ message: string; role: RoleRecord }>(`admin/roles/${role.id}/duplicate/`, {
        method: "POST",
      });
      triggerToast(res.message);
      loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to duplicate role.");
    }
  };

  const handleDelete = async (role: RoleRecord) => {
    if (role.is_system_role) {
      alert("System protected roles cannot be deleted.");
      return;
    }
    const confirmMsg = role.user_count > 0
      ? `Role '${role.name}' has ${role.user_count} assigned staff members. Deleting it will detach them safely. Proceed?`
      : `Permanently delete custom role '${role.name}'?`;

    if (!confirm(confirmMsg)) return;

    try {
      const res = await api<{ message: string }>(`admin/roles/${role.id}/`, { method: "DELETE" });
      triggerToast(res.message);
      loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to delete role.");
    }
  };

  const handleAssignRoleSubmit = async () => {
    if (!selectedUserToAssign) return;
    setAssigningRole(true);
    try {
      const res = await api<{ message: string }>(`admin/users/${selectedUserToAssign}/assign-role/`, {
        method: "POST",
        body: JSON.stringify({ role_id: assignRoleTargetId ? parseInt(assignRoleTargetId, 10) : null }),
      });
      triggerToast(res.message);
      setSelectedUserToAssign(null);
      setAssignRoleTargetId("");
      loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to assign role.");
    } finally {
      setAssigningRole(false);
    }
  };

  const viewAssignedUsers = async (r: RoleRecord) => {
    try {
      const res = await api<{ role: RoleRecord }>(`admin/roles/${r.id}/`);
      setViewingAssignedRole(res.role);
    } catch {
      setViewingAssignedRole(r);
    }
  };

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
          <span className="grid size-10 place-items-center rounded-2xl bg-indigo-500/10 text-indigo-400 border border-indigo-500/20">
            <Shield size={20} />
          </span>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-white">Roles & Permissions</h1>
            <p className="text-xs text-white/50">Manage dynamic staff roles, granular module permissions, and user access control.</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={loadData}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2 text-xs font-semibold text-white/70 hover:bg-white/[0.08] hover:text-white transition disabled:opacity-50"
          >
            <RefreshCw size={13} className={loading ? "animate-spin" : ""} />
            Refresh
          </button>
          <button
            onClick={() => setShowCreateModal(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-indigo-500 to-cyan-400 px-4 py-2 text-xs font-bold text-black shadow-lg shadow-indigo-500/20 hover:brightness-110 transition active:scale-95"
          >
            <Plus size={15} />
            Create Custom Role
          </button>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex items-center gap-2 border-b border-white/10 pb-3">
        {[
          { id: "roles", label: `Roles Directory (${roles.length})`, icon: ShieldCheck },
          { id: "matrix", label: "Permission Matrix", icon: Layers },
          { id: "assign", label: "Assign Staff Roles", icon: Users },
        ].map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as typeof activeTab)}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition ${
                isActive
                  ? "bg-indigo-500/10 text-indigo-400 border border-indigo-500/20"
                  : "text-white/50 hover:bg-white/[0.04] hover:text-white"
              }`}
            >
              <Icon size={14} />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Error notification */}
      {errorMsg && (
        <div className="flex items-center gap-3 rounded-2xl border border-rose-500/20 bg-rose-500/10 p-4 text-xs font-semibold text-rose-300">
          <AlertTriangle size={16} className="shrink-0 text-rose-400" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* TAB 1: Roles Directory */}
      {activeTab === "roles" && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {roles.map((role) => (
            <div
              key={role.id}
              className="flex flex-col justify-between rounded-2xl border border-white/10 bg-white/[0.02] p-5 transition hover:border-indigo-500/30 hover:bg-white/[0.03]"
            >
              <div>
                <div className="flex items-center justify-between">
                  <span className="font-bold text-white text-sm">{role.name}</span>
                  {role.is_system_role ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-indigo-500/10 px-2 py-0.5 text-[10px] font-bold text-indigo-400 border border-indigo-500/20">
                      <Lock size={10} /> System Role
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-cyan-500/10 px-2 py-0.5 text-[10px] font-bold text-cyan-400 border border-cyan-500/20">
                      Custom Role
                    </span>
                  )}
                </div>

                <p className="mt-2 text-xs text-white/50 line-clamp-2 min-h-[32px]">
                  {role.description || "No description provided."}
                </p>

                <div className="mt-4 flex items-center justify-between border-t border-white/5 pt-3 text-xs">
                  <div>
                    <p className="text-[10px] uppercase text-white/40">Permissions</p>
                    <p className="font-bold text-indigo-400">{role.permissions_count} / {totalPerms}</p>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase text-white/40">Assigned Users</p>
                    <button
                      onClick={() => viewAssignedUsers(role)}
                      className="font-bold text-white hover:underline text-left"
                    >
                      {role.user_count} staff
                    </button>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase text-white/40">Status</p>
                    <span className={`text-[11px] font-semibold ${role.is_active ? "text-emerald-400" : "text-neutral-500"}`}>
                      {role.is_active ? "Active" : "Disabled"}
                    </span>
                  </div>
                </div>
              </div>

              <div className="mt-5 flex items-center justify-between border-t border-white/5 pt-3">
                <button
                  onClick={() => {
                    handleSelectRoleForMatrix(role);
                    setActiveTab("matrix");
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-cyan-400 hover:text-cyan-300"
                >
                  <Edit3 size={13} /> Configure Permissions
                </button>

                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => handleDuplicate(role)}
                    title="Duplicate Role"
                    className="rounded-lg p-1.5 text-white/40 hover:bg-white/10 hover:text-white transition"
                  >
                    <Copy size={13} />
                  </button>
                  {!role.is_system_role && (
                    <button
                      onClick={() => handleDelete(role)}
                      title="Delete Role"
                      className="rounded-lg p-1.5 text-rose-400/60 hover:bg-rose-500/10 hover:text-rose-400 transition"
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* TAB 2: Interactive Permission Matrix */}
      {activeTab === "matrix" && (
        <div className="space-y-4">
          {/* Role selector banner */}
          <div className="flex flex-col gap-3 rounded-2xl border border-white/10 bg-white/[0.03] p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              <span className="text-xs font-bold uppercase tracking-wider text-white/40">Selected Role:</span>
              <div className="flex flex-wrap items-center gap-1.5">
                {roles.map((r) => (
                  <button
                    key={r.id}
                    onClick={() => handleSelectRoleForMatrix(r)}
                    className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                      selectedRole?.id === r.id
                        ? "bg-indigo-500/20 text-indigo-300 border border-indigo-500/30"
                        : "text-white/40 hover:bg-white/[0.04] hover:text-white"
                    }`}
                  >
                    {r.name}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-3">
              {hasUnsavedPerms && (
                <span className="flex items-center gap-1.5 text-xs font-bold text-amber-400 animate-pulse">
                  <AlertTriangle size={14} /> Unsaved Changes
                </span>
              )}
              <button
                onClick={savePermissionsMatrix}
                disabled={savingMatrix || !hasUnsavedPerms}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-black hover:bg-emerald-400 disabled:opacity-40 transition shadow-lg shadow-emerald-500/20"
              >
                {savingMatrix ? <RefreshCw size={13} className="animate-spin" /> : <Check size={13} />}
                Save Permissions
              </button>
            </div>
          </div>

          {/* Module-by-module matrix */}
          <div className="space-y-4">
            {Object.entries(modules).map(([moduleName, perms]) => {
              const allChecked = perms.every((p) => stagedPermissions.includes(p.code));
              const someChecked = perms.some((p) => stagedPermissions.includes(p.code));

              return (
                <div key={moduleName} className="rounded-2xl border border-white/10 bg-white/[0.02] p-5">
                  <div className="flex items-center justify-between border-b border-white/5 pb-3">
                    <div className="flex items-center gap-2">
                      <h3 className="font-bold text-white text-sm">{moduleName}</h3>
                      <span className="text-xs text-white/40">({perms.filter((p) => stagedPermissions.includes(p.code)).length} / {perms.length} enabled)</span>
                    </div>

                    <div className="flex items-center gap-2 text-xs">
                      <button
                        onClick={() => toggleModuleAll(moduleName, true)}
                        className="text-cyan-400 hover:underline font-semibold"
                      >
                        Select All
                      </button>
                      <span className="text-white/20">|</span>
                      <button
                        onClick={() => toggleModuleAll(moduleName, false)}
                        className="text-white/40 hover:text-white font-semibold"
                      >
                        Clear
                      </button>
                    </div>
                  </div>

                  <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {perms.map((perm) => {
                      const isChecked = stagedPermissions.includes(perm.code);
                      return (
                        <label
                          key={perm.code}
                          className={`flex items-start gap-3 rounded-xl border p-3 cursor-pointer transition ${
                            isChecked
                              ? "border-indigo-500/30 bg-indigo-500/5 text-white"
                              : "border-white/5 bg-white/[0.01] text-white/50 hover:border-white/15 hover:text-white/80"
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => togglePermission(perm.code)}
                            className="mt-0.5 size-4 rounded border-white/20 bg-black/40 text-indigo-500 focus:ring-0"
                          />
                          <div>
                            <p className="text-xs font-bold text-white">{perm.name}</p>
                            <p className="mt-0.5 text-[10px] text-white/40">{perm.description}</p>
                            <span className="mt-1 inline-block font-mono text-[9px] text-indigo-400/80">{perm.code}</span>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 3: Assign Staff Roles */}
      {activeTab === "assign" && (
        <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-white/10 pb-4">
            <div>
              <h3 className="text-sm font-bold text-white">Staff Role Assignment</h3>
              <p className="text-xs text-white/40">Assign granular custom roles to staff and educators.</p>
            </div>

            <div className="relative w-full sm:w-64">
              <Search size={14} className="absolute left-3 top-3 text-white/30" />
              <input
                type="text"
                placeholder="Search staff email..."
                value={assignUserSearch}
                onChange={(e) => setAssignUserSearch(e.target.value)}
                className="w-full rounded-xl border border-white/10 bg-white/[0.03] py-2 pl-9 pr-3 text-xs text-white placeholder-white/30 focus:border-indigo-400 focus:outline-none"
              />
            </div>
          </div>

          <div className="mt-4 divide-y divide-white/5 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="text-white/40 uppercase tracking-wider text-[10px]">
                  <th className="py-2.5 font-semibold">User</th>
                  <th className="py-2.5 font-semibold">Current Custom Role</th>
                  <th className="py-2.5 font-semibold">Assign Role</th>
                  <th className="py-2.5 font-semibold">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {allStudents
                  .filter((u) => !assignUserSearch || u.email.toLowerCase().includes(assignUserSearch.toLowerCase()) || u.full_name.toLowerCase().includes(assignUserSearch.toLowerCase()))
                  .slice(0, 30)
                  .map((u) => (
                    <tr key={u.id} className="hover:bg-white/[0.02]">
                      <td className="py-3 font-semibold text-white">
                        {u.full_name || u.email}
                        <span className="block text-[10px] font-normal text-white/40">{u.email}</span>
                      </td>
                      <td className="py-3">
                        <span className="rounded-full bg-white/5 px-2.5 py-1 text-[11px] font-bold text-white">
                          {u.custom_role || "Standard Student"}
                        </span>
                      </td>
                      <td className="py-3">
                        <select
                          disabled={selectedUserToAssign === u.id && assigningRole}
                          onChange={(e) => {
                            setSelectedUserToAssign(u.id);
                            setAssignRoleTargetId(e.target.value);
                          }}
                          className="rounded-xl border border-white/10 bg-[#0d131f] px-3 py-1.5 text-xs text-white focus:border-indigo-400 focus:outline-none"
                        >
                          <option value="">Revoke / Default</option>
                          {roles.map((r) => (
                            <option key={r.id} value={r.id}>{r.name}</option>
                          ))}
                        </select>
                      </td>
                      <td className="py-3">
                        <button
                          onClick={handleAssignRoleSubmit}
                          disabled={selectedUserToAssign !== u.id || assigningRole}
                          className="rounded-xl bg-indigo-500/20 px-3 py-1 text-xs font-bold text-indigo-300 hover:bg-indigo-500/30 disabled:opacity-30 transition border border-indigo-500/30"
                        >
                          Update
                        </button>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* CREATE ROLE MODAL */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="relative w-full max-w-md rounded-3xl border border-white/10 bg-[#0d131f] p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/10 pb-4">
              <h2 className="text-base font-bold text-white">Create Custom Role</h2>
              <button onClick={() => setShowCreateModal(false)} className="rounded-xl p-1 text-white/50 hover:bg-white/10">
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleCreateRole} className="mt-4 space-y-4 text-xs">
              <div>
                <label className="text-[11px] font-bold uppercase tracking-wider text-white/50">Role Name</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Content Quality Reviewer"
                  value={newRoleName}
                  onChange={(e) => setNewRoleName(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs text-white placeholder-white/30 focus:border-indigo-400 focus:outline-none"
                />
              </div>

              <div>
                <label className="text-[11px] font-bold uppercase tracking-wider text-white/50">Description</label>
                <textarea
                  rows={2}
                  placeholder="Describe the duties and intended scope of this role..."
                  value={newRoleDesc}
                  onChange={(e) => setNewRoleDesc(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs text-white placeholder-white/30 focus:border-indigo-400 focus:outline-none"
                />
              </div>

              <div>
                <label className="text-[11px] font-bold uppercase tracking-wider text-white/50">Start From Template (Optional)</label>
                <select
                  value={templateSlug}
                  onChange={(e) => setTemplateSlug(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-white/10 bg-[#0d131f] p-2.5 text-xs text-white focus:border-indigo-400 focus:outline-none"
                >
                  <option value="">Blank Permissions</option>
                  {roles.map((r) => (
                    <option key={r.id} value={r.slug}>{r.name} ({r.permissions_count} perms)</option>
                  ))}
                </select>
              </div>

              <div className="mt-5 flex items-center justify-end gap-3 border-t border-white/10 pt-4">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="rounded-xl px-4 py-2 text-xs font-semibold text-white/50 hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creatingRole}
                  className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-indigo-500 to-cyan-400 px-5 py-2.5 text-xs font-bold text-black shadow-lg shadow-indigo-500/20 hover:brightness-110 disabled:opacity-50"
                >
                  {creatingRole ? <RefreshCw size={13} className="animate-spin" /> : <Plus size={13} />}
                  Create Role
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* VIEW ASSIGNED USERS MODAL */}
      {viewingAssignedRole && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="relative w-full max-w-lg rounded-3xl border border-white/10 bg-[#0d131f] p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/10 pb-4">
              <div>
                <h2 className="text-base font-bold text-white">Users with {viewingAssignedRole.name}</h2>
                <p className="text-xs text-white/40">{viewingAssignedRole.user_count} total staff members</p>
              </div>
              <button onClick={() => setViewingAssignedRole(null)} className="rounded-xl p-1 text-white/50 hover:bg-white/10">
                <X size={18} />
              </button>
            </div>

            <div className="mt-4 max-h-60 overflow-y-auto divide-y divide-white/5 text-xs">
              {viewingAssignedRole.assigned_users?.map((u) => (
                <div key={u.id} className="py-2.5 flex items-center justify-between">
                  <div>
                    <p className="font-semibold text-white">{u.full_name || u.email}</p>
                    <p className="text-[10px] text-white/40">{u.email}</p>
                  </div>
                  <span className="text-[10px] text-white/30">Joined {new Date(u.date_joined).toLocaleDateString()}</span>
                </div>
              ))}
              {(!viewingAssignedRole.assigned_users || viewingAssignedRole.assigned_users.length === 0) && (
                <p className="py-8 text-center text-white/40">No staff members currently assigned to this role.</p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
