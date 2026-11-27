import HealthStatus from '@/components/HealthStatus';
import AuthStage from '@/components/auth-ui/AuthStage';

export const metadata = { title: 'Status · Flight Talk' };

export default function StatusPage() {
  return (
    <AuthStage variant="center">
      <section className="space-y-8">
        <div className="ft-rise" style={{ '--ft-d': '80ms' }}>
          <h1
            className="text-5xl font-semibold leading-none tracking-tight text-white sm:text-6xl"
            style={{ fontFamily: 'var(--font-ft-display)' }}
          >
            System status
          </h1>
          <p className="mt-3 text-lg text-slate-300">API and database health.</p>
        </div>
        <HealthStatus />
      </section>
    </AuthStage>
  );
}
