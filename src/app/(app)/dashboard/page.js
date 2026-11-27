import { requirePageUser } from '@/lib/pageAuth';
import Link from 'next/link';
import RoleGuard from '@/components/auth/RoleGuard';
import MonitorBoard from '@/components/monitor/MonitorBoard';
import DashboardHero from '@/components/monitor/DashboardHero';
import { fontClasses } from '@/components/auth-ui/fonts';
import { ROLES } from '@/models/constants';

export const metadata = { title: 'Dashboard · Flight Talk' };

export default async function DashboardPage() {
  const user = await requirePageUser({ roles: [ROLES.MANAGER, ROLES.SUPERVISOR] });

  return (
    <section className={`${fontClasses} flex flex-col gap-6`}>
      <div>
        <DashboardHero user={{ name: user.name, employeeId: user.employeeId, role: user.role }} />
        <MonitorBoard />
      </div>

      <div className="grid gap-4 sm:grid-cols-2" style={{ fontFamily: 'var(--font-ft-body), ui-sans-serif, system-ui, sans-serif' }}>
        <div className="ft-tile ft-rise flex flex-col items-start p-5" style={{ '--ft-d': '500ms' }}>
          <h2 className="text-3xl font-semibold" style={{ fontFamily: 'var(--font-ft-display)' }}>Monitor flights</h2>
          <p className="mt-1 text-sm text-slate-600">Visible to managers and supervisors.</p>
          <Link href="/flights" className="ft-btn-dark mt-4">
            Manage flight rooms
          </Link>
        </div>
        <RoleGuard allow={[ROLES.MANAGER]}>
          <div
            data-testid="manager-only"
            className="ft-rise flex flex-col items-start rounded-[20px] border border-amber-300 bg-gradient-to-br from-amber-50 to-amber-100 p-5"
            style={{ '--ft-d': '580ms' }}
          >
            <h2 className="text-3xl font-semibold text-slate-900" style={{ fontFamily: 'var(--font-ft-display)' }}>Manager tools</h2>
            <p className="mt-1 text-sm text-slate-700">
              Staff management and the checklist template. Visible to managers only.
            </p>
            <Link href="/staff" className="ft-btn-amber mt-4">
              Manage staff accounts
            </Link>
          </div>
        </RoleGuard>
      </div>
    </section>
  );
}
