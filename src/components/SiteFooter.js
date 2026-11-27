'use client';

// Flight Talk - developed by Pradeep.
import { usePathname } from 'next/navigation';

/** Signed-in pages use the light theme; everything else (login, password, refresh) uses the dark night-apron stage. */
const LIGHT_PREFIXES = [
  '/dashboard',
  '/my-flights',
  '/flights',
  '/staff',
  '/allocation',
  '/checklist-templates',
  '/rooms',
  '/archives',
  '/status',
];

function isLightPage(pathname) {
  return LIGHT_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/** Slim credit line shown at the bottom of every page, themed to match the page above it. */
export default function SiteFooter() {
  const pathname = usePathname() || '/';
  const light = isLightPage(pathname);

  const shell = light
    ? 'border-t border-slate-200 bg-white text-slate-500'
    : 'border-t border-white/10 bg-[#070d1a] text-slate-400';
  const name = light ? 'text-slate-800' : 'text-amber-300';
  const line = light ? 'bg-slate-200' : 'bg-white/15';

  return (
    <footer className={`flex h-11 items-center justify-center gap-3 text-xs ${shell}`}>
      <span aria-hidden="true" className={`h-px w-8 sm:w-14 ${line}`} />
      <span className="inline-flex items-center gap-2 tracking-wide">
        <span aria-hidden="true" className="text-amber-400">
          ✈
        </span>
        <span>Crafted by</span>
        <span className={`font-semibold tracking-wider ${name}`}>Pradeep</span>
      </span>
      <span aria-hidden="true" className={`h-px w-8 sm:w-14 ${line}`} />
    </footer>
  );
}