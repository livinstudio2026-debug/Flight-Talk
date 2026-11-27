import { redirect } from 'next/navigation';
import AppShell from '@/components/AppShell';
import ChangePasswordForm from './ChangePasswordForm';
import { fontClasses } from '@/components/auth-ui/fonts';
import { getServerUser, toPublicUser } from '@/lib/auth';

export const metadata = { title: 'Change password · Flight Talk' };

export default async function ChangePasswordPage() {
  const user = await getServerUser();
  if (!user) redirect('/login?next=/change-password');

  return (
    <AppShell user={toPublicUser(user)}>
      <div
        className={`${fontClasses} mx-auto w-full max-w-lg py-2 sm:py-6`}
        style={{ fontFamily: 'var(--font-ft-body), ui-sans-serif, system-ui, sans-serif' }}
      >
        <div className="ft-pass-in ft-cp-card">
          <div className="ft-cp-hero">
            <div className="flex items-center gap-4">
              <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-amber-400 text-2xl text-slate-900 shadow-lg shadow-amber-500/30" aria-hidden="true">
                🔐
              </span>
              <div>
                <h1
                  className="text-4xl font-semibold leading-none tracking-tight"
                  style={{ fontFamily: 'var(--font-ft-display)' }}
                >
                  Change password
                </h1>
                <p className="mt-1.5 text-sm text-slate-300">
                  {user.employeeId ? `Signed in as ${user.employeeId}` : 'Keep your account secure'}
                </p>
              </div>
            </div>
          </div>

          <div className="p-5 sm:p-7">
            {user.mustChangePassword && (
              <p className="mb-5 flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm leading-relaxed text-amber-900">
                <span aria-hidden="true" className="mt-0.5">⚠</span>
                <span>You are using a temporary password. Please choose a new one to continue.</span>
              </p>
            )}
            <ChangePasswordForm role={user.role} />
          </div>
        </div>
      </div>
    </AppShell>
  );
}
