'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/components/auth/AuthProvider';
import { apiJson } from '@/lib/apiClient';
import { ROLES } from '@/models/constants';
import { ErrorBanner } from '@/components/ui/Field';
import Avatar from '@/components/ui/Avatar';
import ThemedConfirm from '@/components/ui/ThemedConfirm';
import { fontClasses } from '@/components/auth-ui/fonts';
import AddStaffModal from './AddStaffModal';
import EditStaffDrawer from './EditStaffDrawer';
import TempPasswordDialog from './TempPasswordDialog';

const PAGE_SIZE = 15;

const DISPLAY = { fontFamily: 'var(--font-ft-display)' };

const ROLE_STYLES = {
  MANAGER: 'bg-indigo-100 text-indigo-800',
  SUPERVISOR: 'bg-sky-100 text-sky-800',
  STAFF: 'bg-emerald-100 text-emerald-800',
};

const ACTIVE_FILTERS = [
  { value: '', label: 'All' },
  { value: 'true', label: 'Active' },
  { value: 'false', label: 'Inactive' },
];

function formatLastLogin(value) {
  if (!value) return 'Never';
  return new Date(value).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
}

function RolePill({ role }) {
  return (
    <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${ROLE_STYLES[role] ?? 'bg-slate-100 text-slate-700'}`}>
      {role}
    </span>
  );
}

function StatusBadge({ user }) {
  const look = !user.isActive
    ? { pill: 'bg-slate-200 text-slate-700', dot: 'bg-slate-400', text: 'Inactive' }
    : user.isLocked
      ? { pill: 'bg-amber-100 text-amber-800', dot: 'bg-amber-500', text: 'Locked' }
      : { pill: 'bg-emerald-100 text-emerald-800', dot: 'bg-emerald-500', text: 'Active' };
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${look.pill}`}>
      <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${look.dot}`} />
      {look.text}
    </span>
  );
}

function Skeletons() {
  return (
    <div className="space-y-3 p-4" aria-hidden="true">
      {[0, 1, 2, 3, 4].map((i) => (
        <div key={i} className="flex items-center gap-4">
          <div className="ft-skel h-10 w-10 !rounded-[14px]" />
          <div className="ft-skel h-8 flex-1" />
          <div className="ft-skel hidden h-8 w-24 sm:block" />
          <div className="ft-skel hidden h-8 w-24 md:block" />
        </div>
      ))}
    </div>
  );
}

function Actions({ u, isMe, setDialog }) {
  return (
    <div className="flex flex-wrap items-center gap-1 lg:justify-end">
      <button type="button" onClick={() => setDialog({ type: 'edit', user: u })} className="ft-link-act">
        Edit
      </button>
      <button
        type="button"
        disabled={isMe}
        title={isMe ? 'Use Password in the top bar to change your own password' : undefined}
        onClick={() => setDialog({ type: 'reset', user: u })}
        className="ft-link-act"
      >
        Reset password
      </button>
      {u.isLocked && (
        <button
          type="button"
          onClick={() => setDialog({ type: 'unlock', user: u })}
          className="ft-link-act !text-amber-700 hover:!bg-amber-50"
        >
          Unlock
        </button>
      )}
      <button
        type="button"
        disabled={isMe && u.isActive}
        title={isMe ? 'You cannot deactivate yourself' : undefined}
        onClick={() => setDialog({ type: 'status', user: u })}
        className={`ft-link-act ${u.isActive ? '!text-red-700 hover:!bg-red-50' : '!text-emerald-700 hover:!bg-emerald-50'}`}
      >
        {u.isActive ? 'Deactivate' : 'Activate'}
      </button>
    </div>
  );
}

export default function StaffManager() {
  const { user: me } = useAuth();

  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [role, setRole] = useState('');
  const [active, setActive] = useState('');
  const [page, setPage] = useState(1);
  const [reloadKey, setReloadKey] = useState(0);

  const [result, setResult] = useState({ key: null, data: null, error: '' });
  const [dialog, setDialog] = useState(null); // { type, user?, temporaryPassword? }
  const [notice, setNotice] = useState('');

  // Debounce typing in the search box.
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const params = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE) });
  if (search) params.set('search', search);
  if (role) params.set('role', role);
  if (active) params.set('active', active);
  const queryKey = `${params.toString()}#${reloadKey}`;
  const loading = result.key !== queryKey;

  useEffect(() => {
    let cancelled = false;
    apiJson(`/api/users?${queryKey.split('#')[0]}`)
      .then((data) => {
        if (!cancelled) setResult({ key: queryKey, data, error: '' });
      })
      .catch((err) => {
        if (!cancelled) setResult({ key: queryKey, data: null, error: err.message });
      });
    return () => {
      cancelled = true;
    };
  }, [queryKey]);

  const reload = () => setReloadKey((k) => k + 1);
  const closeDialog = () => setDialog(null);
  const data = result.data;
  const users = data?.users ?? [];
  const pagination = data?.pagination;

  function onCreated({ user, temporaryPassword }) {
    setDialog({ type: 'credentials', title: 'Account created', user, temporaryPassword });
    setNotice('');
    reload();
  }

  function onSaved(user) {
    closeDialog();
    setNotice(`Saved changes to ${user.name}.`);
    reload();
  }

  async function toggleStatus(user) {
    await apiJson(`/api/users/${user.id}/status`, {
      method: 'PATCH',
      json: { isActive: !user.isActive },
    });
    closeDialog();
    setNotice(
      user.isActive
        ? `${user.name} was deactivated and signed out.`
        : `${user.name} was reactivated.`,
    );
    reload();
  }

  async function unlockAccount(user) {
    await apiJson(`/api/users/${user.id}/unlock`, { method: 'POST', json: {} });
    closeDialog();
    setNotice(`${user.name} was unlocked and can sign in again.`);
    reload();
  }

  async function resetPassword(user) {
    const res = await apiJson(`/api/users/${user.id}/reset-password`, { method: 'POST', json: {} });
    setDialog({
      type: 'credentials',
      title: 'Password reset',
      user: res.user,
      temporaryPassword: res.temporaryPassword,
    });
    setNotice('');
    reload();
  }

  return (
    <section
      className={`${fontClasses} flex flex-col gap-5`}
      style={{ fontFamily: 'var(--font-ft-body), ui-sans-serif, system-ui, sans-serif' }}
    >
      <div className="ft-band ft-pass-in px-6 pb-9 pt-7 sm:px-9 sm:pt-9">
        <div className="flex flex-wrap items-end justify-between gap-5">
          <div>
            <h1 className="text-5xl font-semibold leading-none tracking-tight sm:text-6xl" style={DISPLAY}>
              Staff management
            </h1>
            <p className="mt-3 max-w-md text-base text-slate-300">
              Create accounts, change roles and control access.
            </p>
            {pagination && (
              <p className="mt-4 inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-sm font-medium text-amber-200">
                <span aria-hidden="true" className="ft-pulse h-2 w-2 rounded-full bg-emerald-400 text-emerald-400/60" />
                {pagination.total} {pagination.total === 1 ? 'account' : 'accounts'} match
              </p>
            )}
          </div>
          <button type="button" onClick={() => setDialog({ type: 'add' })} className="ft-btn-amber !px-5 !py-3">
            + Add staff
          </button>
        </div>
      </div>

      <div className="ft-toolbar ft-rise grid gap-3 p-3 lg:grid-cols-[1fr_auto_auto] lg:items-center" style={{ '--ft-d': '120ms' }}>
        <div className="relative">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input
            type="search"
            aria-label="Search staff"
            placeholder="Search name, employee ID or email"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            className="ft-input-s !pl-10"
          />
        </div>
        <select
          aria-label="Filter by role"
          value={role}
          onChange={(e) => {
            setRole(e.target.value);
            setPage(1);
          }}
          className="ft-select !py-2.5 lg:w-48"
        >
          <option value="">All roles</option>
          <option value={ROLES.MANAGER}>Managers</option>
          <option value={ROLES.SUPERVISOR}>Supervisors</option>
          <option value={ROLES.STAFF}>Staff</option>
        </select>
        <div role="group" aria-label="Filter by status" className="ft-segs w-full justify-between lg:w-auto">
          {ACTIVE_FILTERS.map((f) => (
            <button
              key={f.label}
              type="button"
              aria-pressed={active === f.value}
              onClick={() => {
                setActive(f.value);
                setPage(1);
              }}
              className="ft-seg-btn flex-1 lg:flex-none"
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {notice && (
        <p
          role="status"
          className="ft-rise flex items-start justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
        >
          <span className="flex items-start gap-2">
            <span aria-hidden="true" className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-emerald-500 text-xs font-bold text-white">✓</span>
            {notice}
          </span>
          <button type="button" onClick={() => setNotice('')} aria-label="Dismiss message" className="-my-1 rounded-lg px-2 text-lg leading-none text-emerald-800 hover:bg-emerald-100">
            ×
          </button>
        </p>
      )}
      <ErrorBanner>{result.error}</ErrorBanner>

      <div className={`ft-tile overflow-hidden transition-opacity ${loading && data ? 'opacity-60' : ''}`} aria-busy={loading}>
        {loading && !data && (
          <>
            <p className="sr-only" role="status">Loading…</p>
            <Skeletons />
          </>
        )}

        {/* Desktop: table */}
        {(data || !loading) && (
          <table className="hidden w-full text-left text-sm lg:table">
            <thead className="border-b border-slate-200 bg-slate-50 text-sm text-slate-500">
              <tr>
                <th scope="col" className="px-5 py-3.5 font-semibold">Employee</th>
                <th scope="col" className="px-4 py-3.5 font-semibold">Role</th>
                <th scope="col" className="px-4 py-3.5 font-semibold">Department</th>
                <th scope="col" className="px-4 py-3.5 font-semibold">Status</th>
                <th scope="col" className="px-4 py-3.5 font-semibold">Last sign-in</th>
                <th scope="col" className="px-5 py-3.5 text-right font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {users.map((u, i) => {
                const isMe = u.id === me.id;
                return (
                  <tr
                    key={u.id}
                    data-testid={`staff-row-${u.employeeId}`}
                    className="ft-trow ft-rise"
                    style={{ '--ft-d': `${Math.min(i, 10) * 40 + 160}ms` }}
                  >
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-3">
                        <Avatar name={u.name} />
                        <div className="min-w-0">
                          <div className="font-semibold">
                            {u.name}
                            {isMe && <span className="ml-2 text-xs font-normal text-slate-500">(you)</span>}
                          </div>
                          <div className="text-xs text-slate-500">
                            {u.employeeId} · {u.email}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3.5"><RolePill role={u.role} /></td>
                    <td className="px-4 py-3.5 text-slate-600">{u.department || '—'}</td>
                    <td className="px-4 py-3.5">
                      <StatusBadge user={u} />
                      {u.mustChangePassword && <div className="mt-1 text-xs text-slate-500">Temporary password</div>}
                    </td>
                    <td className="px-4 py-3.5 text-slate-600">{formatLastLogin(u.lastLoginAt)}</td>
                    <td className="px-5 py-3.5"><Actions u={u} isMe={isMe} setDialog={setDialog} /></td>
                  </tr>
                );
              })}
              {!loading && users.length === 0 && !result.error && (
                <tr>
                  <td colSpan={6} className="px-4 py-14 text-center">
                    <EmptyState />
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}

        {/* Phones and tablets: cards */}
        {(data || !loading) && (
          <ul className="divide-y divide-slate-100 lg:hidden">
            {users.map((u, i) => {
              const isMe = u.id === me.id;
              return (
                <li
                  key={u.id}
                  data-testid={`staff-card-${u.employeeId}`}
                  className="ft-rise space-y-3 p-4 sm:p-5"
                  style={{ '--ft-d': `${Math.min(i, 8) * 50 + 160}ms` }}
                >
                  <div className="flex items-start gap-3">
                    <Avatar name={u.name} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-semibold">
                        {u.name}
                        {isMe && <span className="ml-2 text-xs font-normal text-slate-500">(you)</span>}
                      </div>
                      <div className="truncate text-xs text-slate-500">{u.employeeId} · {u.email}</div>
                    </div>
                    <StatusBadge user={u} />
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-600">
                    <RolePill role={u.role} />
                    <span>{u.department || 'No department'}</span>
                    <span className="text-xs text-slate-500">Last sign-in: {formatLastLogin(u.lastLoginAt)}</span>
                  </div>
                  {u.mustChangePassword && <div className="text-xs text-slate-500">Temporary password</div>}
                  <Actions u={u} isMe={isMe} setDialog={setDialog} />
                </li>
              );
            })}
            {!loading && users.length === 0 && !result.error && (
              <li className="px-4 py-12"><EmptyState /></li>
            )}
          </ul>
        )}
      </div>

      {pagination && (
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-slate-600">
          <span>
            {pagination.total} {pagination.total === 1 ? 'account' : 'accounts'} · page {pagination.page} of {pagination.totalPages}
          </span>
          <div className="flex gap-2">
            <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="ft-btn-ghost">
              Previous
            </button>
            <button type="button" disabled={page >= pagination.totalPages} onClick={() => setPage((p) => p + 1)} className="ft-btn-dark">
              Next
            </button>
          </div>
        </div>
      )}

      {dialog?.type === 'add' && <AddStaffModal onClose={closeDialog} onCreated={onCreated} />}
      {dialog?.type === 'edit' && (
        <EditStaffDrawer user={dialog.user} onClose={closeDialog} onSaved={onSaved} />
      )}
      {dialog?.type === 'credentials' && (
        <TempPasswordDialog
          title={dialog.title}
          user={dialog.user}
          temporaryPassword={dialog.temporaryPassword}
          onClose={closeDialog}
        />
      )}
      {dialog?.type === 'status' && (
        <ThemedConfirm
          title={dialog.user.isActive ? `Deactivate ${dialog.user.name}?` : `Activate ${dialog.user.name}?`}
          confirmLabel={dialog.user.isActive ? 'Deactivate' : 'Activate'}
          danger={dialog.user.isActive}
          onConfirm={() => toggleStatus(dialog.user)}
          onClose={closeDialog}
        >
          <p>
            {dialog.user.isActive
              ? 'They will be signed out immediately and will not be able to sign in or use the app until reactivated.'
              : 'They will be able to sign in again with their current password.'}
          </p>
        </ThemedConfirm>
      )}
      {dialog?.type === 'unlock' && (
        <ThemedConfirm
          title={`Unlock ${dialog.user.name}?`}
          confirmLabel="Unlock account"
          onConfirm={() => unlockAccount(dialog.user)}
          onClose={closeDialog}
        >
          <p>
            This clears the lockout and the failed-attempt counters, so they can try signing in
            again straight away. Their password is not changed.
          </p>
        </ThemedConfirm>
      )}
      {dialog?.type === 'reset' && (
        <ThemedConfirm
          title={`Reset password for ${dialog.user.name}?`}
          confirmLabel="Reset password"
          onConfirm={() => resetPassword(dialog.user)}
          onClose={closeDialog}
        >
          <p>
            A new temporary password will be generated. Their current password stops working, they
            are signed out on every device, and they must choose a new password at next sign-in.
          </p>
        </ThemedConfirm>
      )}
    </section>
  );
}

function EmptyState() {
  return (
    <div className="flex flex-col items-center gap-3 text-center">
      <span className="grid h-14 w-14 place-items-center rounded-2xl bg-slate-900 text-2xl text-amber-300" aria-hidden="true">👥</span>
      <p className="text-3xl font-semibold text-slate-900" style={DISPLAY}>No staff match these filters</p>
      <p className="max-w-sm text-sm text-slate-600">Try a different search, role or status.</p>
    </div>
  );
}
