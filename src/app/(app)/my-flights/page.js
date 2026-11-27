import { requirePageUser } from '@/lib/pageAuth';
import MyFlights from '@/components/flights/MyFlights';
import { fontClasses } from '@/components/auth-ui/fonts';
import { ROLES } from '@/models/constants';

export const metadata = { title: 'My flights · Flight Talk' };

export default async function MyFlightsPage() {
  const user = await requirePageUser({ roles: [ROLES.STAFF] });

  return (
    <section
      className={`${fontClasses} flex flex-col gap-5`}
      style={{ fontFamily: 'var(--font-ft-body), ui-sans-serif, system-ui, sans-serif' }}
    >
      <div className="ft-band ft-pass-in px-6 pb-10 pt-7 sm:px-9 sm:pt-9">
        <h1
          className="text-5xl font-semibold leading-none tracking-tight sm:text-6xl"
          style={{ fontFamily: 'var(--font-ft-display)' }}
        >
          My flights
        </h1>
        <p className="mt-3 text-base text-slate-300">
          Signed in as <strong className="font-semibold text-white">{user.name}</strong> ({user.employeeId}) · {user.role}
        </p>
      </div>
      <MyFlights />
    </section>
  );
}
