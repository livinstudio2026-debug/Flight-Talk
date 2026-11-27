import { redirect } from 'next/navigation';
import AuthStage from '@/components/auth-ui/AuthStage';
import LoginForm from './LoginForm';
import { getServerUser } from '@/lib/auth';
import { roleHome, safeNext } from '@/lib/roles';

export const metadata = { title: 'Sign in · Flight Talk' };

export default async function LoginPage({ searchParams }) {
  const { next } = await searchParams;

  const user = await getServerUser();
  if (user) {
    redirect(user.mustChangePassword ? '/change-password' : (safeNext(next) ?? roleHome(user.role)));
  }

  return (
    <AuthStage>
      <div className="ft-pass-in ft-pass w-full max-w-md">
        <span className="ft-pass-edge" aria-hidden="true" />
        <div className="ft-pass-top">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-sm font-medium text-slate-500">Ground crew access</p>
              <h2
                className="mt-1 text-4xl font-semibold leading-none tracking-tight"
                style={{ fontFamily: 'var(--font-ft-display)' }}
              >
                Sign in
              </h2>
            </div>
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-slate-900 text-lg text-amber-300" aria-hidden="true">
              ✈
            </span>
          </div>
          <p className="mt-3 text-sm leading-relaxed text-slate-600">
            Use your employee ID or email and your password.
          </p>
        </div>
        <div className="ft-pass-bottom">
          <LoginForm next={safeNext(next)} />
        </div>
      </div>
    </AuthStage>
  );
}
