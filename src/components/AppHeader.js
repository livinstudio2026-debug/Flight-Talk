'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useAuth } from '@/components/auth/AuthProvider';
import { roleHome } from '@/lib/roles';
import ConnectionStatus from '@/components/realtime/ConnectionStatus';
import NotificationBell from '@/components/notifications/NotificationBell';
import Avatar from '@/components/ui/Avatar';
import { fontClasses } from '@/components/auth-ui/fonts';

const ROLE_STYLES = {
  MANAGER: 'bg-indigo-400/20 text-indigo-200 ring-indigo-300/30',
  SUPERVISOR: 'bg-sky-400/20 text-sky-200 ring-sky-300/30',
  STAFF: 'bg-emerald-400/20 text-emerald-200 ring-emerald-300/30',
};

// Navigation grows phase by phase; each entry is shown only to the roles listed.
const NAV = [
  { href: '/dashboard', label: 'Dashboard', roles: ['MANAGER', 'SUPERVISOR'] },
  { href: '/flights', label: 'Flights', roles: ['MANAGER', 'SUPERVISOR'] },
  { href: '/archives', label: 'Archives', roles: ['MANAGER', 'SUPERVISOR'] },
  { href: '/allocation', label: 'Allocation', roles: ['MANAGER'] },
  { href: '/checklist-templates', label: 'Checklist', roles: ['MANAGER'] },
  { href: '/staff', label: 'Staff', roles: ['MANAGER'] },
  { href: '/my-flights', label: 'My flights', roles: ['STAFF'] },
];

export default function AppHeader() {
  const { user, logout } = useAuth();
  const pathname = usePathname();
  const links = NAV.filter((item) => item.roles.includes(user.role));
  const [drawer, setDrawer] = useState(false); // phones/tablets: links
  const [menu, setMenu] = useState(false); // account menu
  const menuBox = useRef(null);
  const [lastPath, setLastPath] = useState(pathname);

  // Close both panels after navigating.
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setDrawer(false);
    setMenu(false);
  }

  useEffect(() => {
    if (!menu) return undefined;
    const onPointer = (event) => {
      if (menuBox.current && !menuBox.current.contains(event.target)) setMenu(false);
    };
    const onKey = (event) => {
      if (event.key === 'Escape') setMenu(false);
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [menu]);

  useEffect(() => {
    if (!drawer) return undefined;
    const onKey = (event) => {
      if (event.key === 'Escape') setDrawer(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [drawer]);

  const isCurrent = (href) => pathname === href || pathname.startsWith(`${href}/`);
  const roleBadge = (
    <span
      className={`rounded-full px-2.5 py-0.5 text-[0.7rem] font-semibold tracking-wide ring-1 ring-inset ${ROLE_STYLES[user.role] ?? 'bg-white/10 text-white ring-white/20'}`}
    >
      {user.role}
    </span>
  );

  return (
    <header
      className={`${fontClasses} ft-nav`}
      style={{ fontFamily: 'var(--font-ft-body), ui-sans-serif, system-ui, sans-serif' }}
    >
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center gap-3 px-4">
        <Link href={roleHome(user.role)} className="ft-brand flex shrink-0 items-center gap-2.5">
          <span aria-hidden="true" className="ft-brand-mark">✈</span>
          <span
            className="text-[1.7rem] font-semibold leading-none tracking-wide text-white"
            style={{ fontFamily: 'var(--font-ft-display)' }}
          >
            Flight Talk
          </span>
        </Link>

        {links.length > 0 && (
          <nav aria-label="Main" className="ml-3 hidden flex-1 items-center gap-0.5 lg:flex">
            {links.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                aria-current={isCurrent(item.href) ? 'page' : undefined}
                className="ft-navlink"
              >
                {item.label}
              </Link>
            ))}
          </nav>
        )}
        <div className="flex-1 lg:hidden" />

        <div className="flex items-center gap-2 sm:gap-3">
          <ConnectionStatus />
          <NotificationBell />

          <div ref={menuBox} className="relative">
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={menu}
              aria-label={`Account menu for ${user.name}`}
              onClick={() => setMenu((v) => !v)}
              className="ft-profile"
            >
              <Avatar name={user.name} className="!h-8 !w-8 !rounded-[10px] !text-base" />
              <span className="hidden min-w-0 text-left leading-tight xl:block">
                <span className="block max-w-32 truncate text-sm font-semibold">{user.name}</span>
                <span className="block text-[0.7rem] text-slate-400">{user.employeeId}</span>
              </span>
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={`hidden text-slate-400 transition-transform sm:block ${menu ? 'rotate-180' : ''}`}>
                <path d="m6 9 6 6 6-6" />
              </svg>
            </button>
            {menu && (
              <div
                role="menu"
                aria-label="Account"
                className="ft-drop absolute right-0 top-full z-40 mt-2 w-64 max-w-[calc(100vw-1.5rem)] rounded-2xl bg-[#fbf8f1] p-2 text-[#101a2c] shadow-2xl ring-1 ring-black/10"
              >
                <div className="flex items-center gap-3 px-2.5 py-2.5">
                  <Avatar name={user.name} />
                  <div className="min-w-0">
                    <div className="truncate font-semibold">{user.name}</div>
                    <div className="truncate text-xs text-slate-500">{user.employeeId}</div>
                  </div>
                </div>
                <div className="px-2.5 pb-2">
                  <span className="rounded-full bg-[#101a2c] px-2.5 py-0.5 text-[0.7rem] font-semibold tracking-wide text-amber-300">
                    {user.role}
                  </span>
                </div>
                <div className="my-1 border-t border-slate-200" />
                <Link href="/change-password" role="menuitem" className="ft-menuitem">
                  <span aria-hidden="true">🔑</span> Password
                </Link>
                <button type="button" role="menuitem" onClick={logout} className="ft-menuitem !text-red-700">
                  <span aria-hidden="true">⎋</span> Sign out
                </button>
              </div>
            )}
          </div>

          {links.length > 0 && (
            <button
              type="button"
              aria-label={drawer ? 'Close menu' : 'Open menu'}
              aria-expanded={drawer}
              aria-controls="ft-mobile-nav"
              onClick={() => setDrawer((v) => !v)}
              className="ft-navbtn ft-hide-lg"
            >
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
                {drawer ? <path d="M6 6l12 12M18 6 6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
              </svg>
            </button>
          )}
        </div>
      </div>

      {drawer && links.length > 0 && (
        <nav id="ft-mobile-nav" aria-label="Main (mobile)" className="ft-drop border-t border-white/10 bg-[#0b1424]/95 px-4 pb-4 pt-3 lg:hidden">
          <ul className="mx-auto grid max-w-6xl gap-1.5 sm:grid-cols-2">
            {links.map((item, i) => (
              <li key={item.href} className="ft-rise" style={{ '--ft-d': `${i * 35}ms` }}>
                <Link
                  href={item.href}
                  aria-current={isCurrent(item.href) ? 'page' : undefined}
                  className="ft-navlink block !py-3 !text-base"
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
          <div className="mx-auto mt-3 flex max-w-6xl items-center justify-between gap-3 border-t border-white/10 pt-3 text-sm text-slate-300">
            <span className="truncate">
              {user.name} · {user.employeeId}
            </span>
            {roleBadge}
          </div>
        </nav>
      )}
    </header>
  );
}
