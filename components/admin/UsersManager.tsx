"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import type { AdminRole } from "@/lib/auth";
import { ROLE_OPTIONS, grantSummary, roleLabel, type AuthorityOption, type ManagedUser, type RoleGrant } from "@/lib/user-management/types";
import { PASSWORD_MIN } from "@/lib/user-management/validation";

type Loaded = {
  mode: "live" | "preview";
  currentUserId: string;
  users: ManagedUser[];
  authorities: AuthorityOption[];
  branches: string[];
  departments: string[];
};

type Dialog =
  | { kind: "add" }
  | { kind: "edit"; user: ManagedUser }
  | { kind: "password"; user: ManagedUser }
  | { kind: "delete"; user: ManagedUser }
  | { kind: "credentials"; title: string; email: string; password: string };

type ApiError = { error: string; code?: string };

const API = "/api/admin/users";

async function request<T>(url: string, init?: RequestInit): Promise<{ ok: true; data: T } | { ok: false; error: string; code?: string }> {
  try {
    const response = await fetch(url, { ...init, headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) }, cache: "no-store" });
    const data = await response.json().catch(() => null);
    if (!response.ok) return { ok: false, error: (data as ApiError | null)?.error ?? "Something went wrong. Please try again.", code: (data as ApiError | null)?.code };
    return { ok: true, data: data as T };
  } catch {
    return { ok: false, error: "Could not reach the server. Check your connection and try again." };
  }
}

/** A readable random temporary password: no look-alike characters. */
function generatePassword(): string {
  const letters = "abcdefghjkmnpqrstuvwxyz";
  const digits = "23456789";
  const bytes = new Uint32Array(10);
  crypto.getRandomValues(bytes);
  const pick = (set: string, n: number) => set[n % set.length];
  const chars = Array.from(bytes, (n, i) => (i === 4 || i === 9 ? pick(digits, n) : pick(letters, n)));
  return chars.join("");
}

const initials = (name: string) => name.replace(/\(sample.*?\)/i, "").trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("");

function formatLastSignIn(value: string | null): string {
  if (!value) return "Never";
  const date = new Date(value);
  return date.toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });
}

/** The Settings > Users screen: everyone who can sign in, what they can open,
 * and add / edit / reset password / delete. It talks only to /api/admin/users,
 * which decides (not this screen) who may do what and whether it is the real
 * list or a preview. */
export function UsersManager() {
  const [data, setData] = useState<Loaded | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<"" | AdminRole>("");
  const [statusFilter, setStatusFilter] = useState<"" | "active" | "inactive">("");

  // Bumping this reloads the list (after an add, edit, reset or delete).
  const [reloadKey, setReloadKey] = useState(0);
  const load = useCallback(async () => { setReloadKey((key) => key + 1); }, []);
  useEffect(() => {
    let cancelled = false;
    request<Loaded>(API).then((result) => {
      if (cancelled) return;
      if (result.ok) { setData(result.data); setLoadError(null); } else setLoadError(result.error);
    });
    return () => { cancelled = true; };
  }, [reloadKey]);

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return (data?.users ?? []).filter((user) =>
      (!needle || user.fullName.toLowerCase().includes(needle) || user.email.toLowerCase().includes(needle)) &&
      (!roleFilter || user.grants.some((grant) => grant.role === roleFilter)) &&
      (!statusFilter || (statusFilter === "active" ? user.isActive : !user.isActive)),
    );
  }, [data, search, roleFilter, statusFilter]);

  if (loadError) return <p className="rounded-md border border-[#b3261e]/30 bg-[#b3261e]/5 px-4 py-3 text-sm text-[#b3261e]">{loadError}</p>;
  if (!data) return <p className="text-sm text-gray-500">Loading users…</p>;

  const flash = (message: string) => { setNotice(message); window.setTimeout(() => setNotice(null), 6000); };
  const done = async (message?: string) => { setDialog(null); await load(); if (message) flash(message); };

  return (
    <div className="flex flex-col gap-6">
      {data.mode === "preview" ? (
        <p className="rounded-md border-2 border-dashed border-amber-400 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-900">
          PREVIEW with made-up sample people. Add, edit, reset and delete all work, but nothing is saved to the real accounts, and the list resets when the server restarts.
        </p>
      ) : (
        <p className="rounded-md border border-[#0b1f3a]/20 bg-[#0b1f3a]/5 px-4 py-3 text-sm font-medium text-[#0b1f3a]">
          LIVE logins. Only developer accounts can see this screen. Every change is saved straight away and recorded in the audit log.
        </p>
      )}

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-gray-500">Settings</p>
          <h1 className="font-heading text-3xl text-[#0b1f3a]">Users</h1>
          <p className="mt-1 max-w-3xl text-sm text-gray-600">Everyone who can sign in to the Payment Desk and what they can open. Add a person, change their access, give them a new temporary password, or remove them.</p>
        </div>
        <button type="button" onClick={() => setDialog({ kind: "add" })} className="rounded-md bg-[#0b1f3a] px-4 py-2 text-sm font-medium text-white hover:bg-[#0b1f3a]/90">+ Add user</button>
      </div>

      {notice ? <p role="status" className="rounded-md border border-[#2e8b57]/30 bg-[#2e8b57]/10 px-4 py-3 text-sm font-medium text-[#0b1f3a]">{notice}</p> : null}

      <div className="flex flex-wrap items-center gap-3">
        <input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search name or email"
          aria-label="Search name or email"
          className="min-w-64 flex-1 rounded-md border border-gray-300 px-3 py-2 text-sm"
        />
        <select aria-label="Filter by access" value={roleFilter} onChange={(event) => setRoleFilter(event.target.value as "" | AdminRole)} className="rounded-md border border-gray-300 px-3 py-2 text-sm">
          <option value="">All access types</option>
          {ROLE_OPTIONS.map((option) => <option key={option.role} value={option.role}>{option.label}</option>)}
        </select>
        <select aria-label="Filter by status" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as "" | "active" | "inactive")} className="rounded-md border border-gray-300 px-3 py-2 text-sm">
          <option value="">Any status</option>
          <option value="active">Active</option>
          <option value="inactive">Switched off</option>
        </select>
      </div>

      <p className="text-sm text-gray-600">{visible.length} {visible.length === 1 ? "person" : "people"}{visible.length !== data.users.length ? ` of ${data.users.length}` : ""}</p>

      <div className="overflow-x-auto rounded-md border border-gray-200">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-gray-200 bg-gray-50 text-xs uppercase tracking-wide text-gray-500">
            <tr>
              <th className="px-4 py-3">Person</th>
              <th className="px-4 py-3">Access</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Last sign-in</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 ? (
              <tr><td colSpan={5} className="px-4 py-8 text-center text-gray-500">No one matches these filters.</td></tr>
            ) : visible.map((user) => (
              <tr key={user.id} className="border-b border-gray-100 last:border-0 hover:bg-gray-50">
                <td className="px-4 py-3">
                  <div className="flex items-center gap-3">
                    <span aria-hidden="true" className="flex h-10 w-10 flex-none items-center justify-center rounded-full bg-[#0b1f3a]/10 text-xs font-semibold text-[#0b1f3a]">{initials(user.fullName)}</span>
                    <div>
                      <div className="font-medium text-[#0b1f3a]">{user.fullName}{user.id === data.currentUserId ? <span className="ml-2 rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-normal text-gray-600">You</span> : null}</div>
                      <div className="text-xs text-gray-500">{user.email}</div>
                    </div>
                  </div>
                </td>
                <td className="px-4 py-3">
                  <div className="flex max-w-md flex-wrap gap-1.5">
                    {user.grants.length === 0 ? <span className="text-xs text-gray-500">No access</span> : user.grants.map((grant) => (
                      <span key={grant.role} title={roleLabel(grant.role)} className="rounded-full border border-[#0b1f3a]/20 bg-[#0b1f3a]/5 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-[#0b1f3a]">{grantSummary(grant)}</span>
                    ))}
                  </div>
                </td>
                <td className="px-4 py-3">
                  <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${user.isActive ? "bg-[#2e8b57]/15 text-[#1f6a41]" : "bg-gray-200 text-gray-600"}`}>{user.isActive ? "Active" : "Switched off"}</span>
                </td>
                <td className="whitespace-nowrap px-4 py-3 text-gray-700">{formatLastSignIn(user.lastLoginAt)}</td>
                <td className="px-4 py-3">
                  <div className="flex justify-end gap-2">
                    <IconButton label={`Edit ${user.fullName}`} onClick={() => setDialog({ kind: "edit", user })}><path d="M12 20h9M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4L16.5 3.5z" /></IconButton>
                    <IconButton label={`Reset password for ${user.fullName}`} onClick={() => setDialog({ kind: "password", user })}><path d="M21 2l-2 2m-7.6 7.6a5.5 5.5 0 11-7.8 7.8 5.5 5.5 0 017.8-7.8zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3" /></IconButton>
                    <IconButton label={`Delete ${user.fullName}`} danger onClick={() => setDialog({ kind: "delete", user })}><path d="M3 6h18M8 6V4h8v2m-9 0l1 14h8l1-14M10 10v6m4-6v6" /></IconButton>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {dialog?.kind === "add" || dialog?.kind === "edit" ? (
        <UserFormDialog
          key={dialog.kind === "edit" ? dialog.user.id : "new"}
          data={data}
          user={dialog.kind === "edit" ? dialog.user : null}
          onClose={() => setDialog(null)}
          onSaved={async (message, credentials) => {
            if (credentials) { await load(); setDialog({ kind: "credentials", title: "Login created", ...credentials }); } else await done(message);
          }}
        />
      ) : null}
      {dialog?.kind === "password" ? (
        <PasswordDialog user={dialog.user} onClose={() => setDialog(null)} onSaved={async (password) => { await load(); setDialog({ kind: "credentials", title: "Password reset", email: dialog.user.email, password }); }} />
      ) : null}
      {dialog?.kind === "delete" ? (
        <DeleteDialog user={dialog.user} isSelf={dialog.user.id === data.currentUserId} onClose={() => setDialog(null)} onDone={done} />
      ) : null}
      {dialog?.kind === "credentials" ? <CredentialsDialog title={dialog.title} email={dialog.email} password={dialog.password} onClose={() => setDialog(null)} /> : null}
    </div>
  );
}

function IconButton({ label, danger, onClick, children }: { label: string; danger?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className={`flex h-9 w-9 items-center justify-center rounded-md border ${danger ? "border-[#b3261e]/30 text-[#b3261e] hover:bg-[#b3261e]/5" : "border-gray-300 text-[#0b1f3a] hover:bg-gray-50"}`}>
      <svg viewBox="0 0 24 24" aria-hidden="true" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{children}</svg>
    </button>
  );
}

function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-label={title} onClick={onClose}>
      <div className={`flex max-h-[92vh] w-full flex-col overflow-hidden rounded-lg bg-white shadow-xl ${wide ? "max-w-2xl" : "max-w-md"}`} onClick={(event) => event.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-gray-200 px-5 py-4">
          <h2 className="font-heading text-xl text-[#0b1f3a]">{title}</h2>
          <button type="button" aria-label="Close" onClick={onClose} className="rounded-md px-2 py-1 text-xl leading-none text-gray-500 hover:bg-gray-100">×</button>
        </div>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
      </div>
    </div>
  );
}

const inputClass = "w-full rounded-md border border-gray-300 px-3 py-2 text-sm outline-none focus:border-[#0b1f3a] focus:ring-2 focus:ring-[#0b1f3a]/20";
const primaryButton = "rounded-md bg-[#0b1f3a] px-4 py-2 text-sm font-medium text-white hover:bg-[#0b1f3a]/90 disabled:opacity-50";
const secondaryButton = "rounded-md border border-gray-300 px-4 py-2 text-sm text-gray-700 hover:bg-gray-50";

function ErrorText({ message }: { message: string | null }) {
  return message ? <p role="alert" className="rounded-md border border-[#b3261e]/30 bg-[#b3261e]/5 px-3 py-2 text-sm text-[#b3261e]">{message}</p> : null;
}

function PasswordField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const [shown, setShown] = useState(true);
  return (
    <div>
      <div className="flex gap-2">
        <input type={shown ? "text" : "password"} value={value} onChange={(event) => onChange(event.target.value)} autoComplete="off" aria-label="Temporary password" className={inputClass} />
        <button type="button" onClick={() => setShown((current) => !current)} className={secondaryButton}>{shown ? "Hide" : "Show"}</button>
        <button type="button" onClick={() => { onChange(generatePassword()); setShown(true); }} className={secondaryButton}>Generate</button>
      </div>
      <p className="mt-1 text-xs text-gray-500">At least {PASSWORD_MIN} characters. Tell the person to change it after their first sign-in.</p>
    </div>
  );
}

function UserFormDialog({ data, user, onClose, onSaved }: {
  data: Loaded;
  user: ManagedUser | null;
  onClose: () => void;
  onSaved: (message: string, credentials?: { email: string; password: string }) => Promise<void>;
}) {
  const editing = user !== null;
  const [fullName, setFullName] = useState(user?.fullName ?? "");
  const [email, setEmail] = useState(user?.email ?? "");
  const [password, setPassword] = useState("");
  const [isActive, setIsActive] = useState(user?.isActive ?? true);
  const [grants, setGrants] = useState<RoleGrant[]>(user?.grants ?? []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const grantFor = (role: AdminRole) => grants.find((grant) => grant.role === role);
  const toggleRole = (role: AdminRole, on: boolean) => setGrants((current) => on ? [...current, { role, recommendingAuthorityId: null, scopeValue: null }] : current.filter((grant) => grant.role !== role));
  const setScope = (role: AdminRole, patch: Partial<RoleGrant>) => setGrants((current) => current.map((grant) => grant.role === role ? { ...grant, ...patch } : grant));

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    const body = { fullName, email, grants: grants.map((grant) => ({ role: grant.role, recommendingAuthorityId: grant.recommendingAuthorityId, scopeValue: grant.scopeValue })), ...(editing ? { isActive } : { password }) };
    const result = await request<{ user: ManagedUser }>(editing ? `${API}/${user.id}` : API, { method: editing ? "PATCH" : "POST", body: JSON.stringify(body) });
    setBusy(false);
    if (!result.ok) { setError(result.error); return; }
    if (editing) await onSaved(`${result.data.user.fullName} was updated.`);
    else await onSaved("", { email: result.data.user.email, password });
  }

  return (
    <Modal title={editing ? `Edit ${user.fullName}` : "Add user"} onClose={onClose} wide>
      <form onSubmit={submit} className="flex flex-col gap-5" noValidate>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm font-medium text-[#0b1f3a]">Full name
            <input value={fullName} onChange={(event) => setFullName(event.target.value)} className={inputClass} autoFocus />
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium text-[#0b1f3a]">Email (their sign-in)
            <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} className={inputClass} />
          </label>
        </div>

        {editing ? (
          <label className="flex items-center gap-3 text-sm text-[#0b1f3a]">
            <input type="checkbox" checked={isActive} onChange={(event) => setIsActive(event.target.checked)} className="h-4 w-4" />
            <span><span className="font-medium">Can sign in</span><span className="block text-xs text-gray-500">Switch off to stop this person signing in without deleting them.</span></span>
          </label>
        ) : (
          <div className="flex flex-col gap-1 text-sm font-medium text-[#0b1f3a]">Temporary password
            <PasswordField value={password} onChange={setPassword} />
          </div>
        )}

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium text-[#0b1f3a]">What they can open</legend>
          {ROLE_OPTIONS.map((option) => {
            const grant = grantFor(option.role);
            return (
              <div key={option.role} className={`rounded-md border p-3 ${grant ? "border-[#0b1f3a]/40 bg-[#0b1f3a]/5" : "border-gray-200"}`}>
                <label className="flex items-start gap-3">
                  <input type="checkbox" checked={Boolean(grant)} onChange={(event) => toggleRole(option.role, event.target.checked)} className="mt-1 h-4 w-4" />
                  <span><span className="text-sm font-medium text-[#0b1f3a]">{option.label}</span><span className="block text-xs text-gray-600">{option.description}</span></span>
                </label>
                {grant && option.needs ? (
                  <div className="mt-2 pl-7">
                    <select
                      aria-label={option.needs === "authority" ? "Recommending authority" : option.needs === "branch" ? "Branch" : "Department"}
                      value={option.needs === "authority" ? grant.recommendingAuthorityId ?? "" : grant.scopeValue ?? ""}
                      onChange={(event) => setScope(option.role, option.needs === "authority" ? { recommendingAuthorityId: event.target.value || null } : { scopeValue: event.target.value || null })}
                      className={inputClass}
                    >
                      <option value="">{option.needs === "authority" ? "Choose the authority" : option.needs === "branch" ? "Choose the branch" : "Choose the department"}</option>
                      {option.needs === "authority" ? data.authorities.map((authority) => <option key={authority.id} value={authority.id}>{authority.authorityName}</option>) : null}
                      {option.needs === "branch" ? data.branches.map((branch) => <option key={branch} value={branch}>{branch}</option>) : null}
                      {option.needs === "department" ? [...new Set([...data.departments, ...(grant.scopeValue ? [grant.scopeValue] : [])])].map((department) => <option key={department} value={department}>{department}</option>) : null}
                    </select>
                  </div>
                ) : null}
              </div>
            );
          })}
        </fieldset>

        <ErrorText message={error} />
        <div className="flex justify-end gap-3 border-t border-gray-200 pt-4">
          <button type="button" onClick={onClose} className={secondaryButton}>Cancel</button>
          <button type="submit" disabled={busy} className={primaryButton}>{busy ? "Saving…" : editing ? "Save changes" : "Create login"}</button>
        </div>
      </form>
    </Modal>
  );
}

function PasswordDialog({ user, onClose, onSaved }: { user: ManagedUser; onClose: () => void; onSaved: (password: string) => Promise<void> }) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    const result = await request(`${API}/${user.id}/password`, { method: "POST", body: JSON.stringify({ password }) });
    setBusy(false);
    if (!result.ok) { setError(result.error); return; }
    await onSaved(password);
  }
  return (
    <Modal title={`Reset password for ${user.fullName}`} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <p className="text-sm text-gray-600">Choose a new temporary password for <span className="font-medium text-[#0b1f3a]">{user.email}</span>. Their old password stops working straight away.</p>
        <PasswordField value={password} onChange={setPassword} />
        <ErrorText message={error} />
        <div className="flex justify-end gap-3 border-t border-gray-200 pt-4">
          <button type="button" onClick={onClose} className={secondaryButton}>Cancel</button>
          <button type="submit" disabled={busy} className={primaryButton}>{busy ? "Saving…" : "Set password"}</button>
        </div>
      </form>
    </Modal>
  );
}

function DeleteDialog({ user, isSelf, onClose, onDone }: { user: ManagedUser; isSelf: boolean; onClose: () => void; onDone: (message?: string) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; code?: string } | null>(null);
  async function remove() {
    setError(null);
    setBusy(true);
    const result = await request(`${API}/${user.id}`, { method: "DELETE" });
    setBusy(false);
    if (!result.ok) { setError({ message: result.error, code: result.code }); return; }
    await onDone(`${user.fullName} was deleted.`);
  }
  async function switchOff() {
    setBusy(true);
    const result = await request(`${API}/${user.id}`, { method: "PATCH", body: JSON.stringify({ isActive: false }) });
    setBusy(false);
    if (!result.ok) { setError({ message: result.error, code: result.code }); return; }
    await onDone(`${user.fullName} was switched off and can no longer sign in.`);
  }
  return (
    <Modal title={`Delete ${user.fullName}?`} onClose={onClose}>
      <div className="flex flex-col gap-4">
        <p className="text-sm text-gray-700">
          This removes the login for <span className="font-medium text-[#0b1f3a]">{user.email}</span> for good, and they will no longer be able to sign in. Forms they already submitted stay as they are.
          {isSelf ? " This is your own login, so it cannot be deleted." : ""}
        </p>
        <ErrorText message={error?.message ?? null} />
        <div className="flex flex-wrap justify-end gap-3 border-t border-gray-200 pt-4">
          <button type="button" onClick={onClose} className={secondaryButton}>Cancel</button>
          {error?.code === "HAS_RECORDS" && user.isActive ? <button type="button" onClick={switchOff} disabled={busy} className={primaryButton}>Switch off instead</button> : null}
          {!error ? <button type="button" onClick={remove} disabled={busy || isSelf} className="rounded-md bg-[#b3261e] px-4 py-2 text-sm font-medium text-white hover:bg-[#b3261e]/90 disabled:opacity-50">{busy ? "Deleting…" : "Delete login"}</button> : null}
        </div>
      </div>
    </Modal>
  );
}

function CredentialsDialog({ title, email, password, onClose }: { title: string; email: string; password: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const text = `Payment Desk login\nEmail: ${email}\nTemporary password: ${password}`;
  return (
    <Modal title={title} onClose={onClose}>
      <div className="flex flex-col gap-4">
        <p className="text-sm text-gray-700">Share these details with the person. <span className="font-medium">This is the only time the password is shown</span>; after this it can only be reset.</p>
        <dl className="rounded-md border border-gray-200 bg-gray-50 p-4 text-sm">
          <dt className="text-xs uppercase tracking-wide text-gray-500">Email</dt>
          <dd className="mb-3 font-medium text-[#0b1f3a]">{email}</dd>
          <dt className="text-xs uppercase tracking-wide text-gray-500">Temporary password</dt>
          <dd className="font-mono font-medium text-[#0b1f3a]">{password}</dd>
        </dl>
        <div className="flex justify-end gap-3 border-t border-gray-200 pt-4">
          <button type="button" onClick={() => { void navigator.clipboard?.writeText(text).then(() => setCopied(true)).catch(() => undefined); }} className={secondaryButton}>{copied ? "Copied" : "Copy details"}</button>
          <button type="button" onClick={onClose} className={primaryButton}>Done</button>
        </div>
      </div>
    </Modal>
  );
}
