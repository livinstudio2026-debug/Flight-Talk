import Link from 'next/link';
import DepartureBoard from './DepartureBoard';
import { fontClasses } from './fonts';

function FlightPath() {
  return (
    <svg viewBox="0 0 400 170" className="h-auto w-full max-w-md" fill="none" aria-hidden="true">
      <path
        d="M 10 150 C 120 20, 260 20, 390 110"
        stroke="rgba(255,178,36,0.55)"
        strokeWidth="2"
        strokeLinecap="round"
        className="ft-path"
      />
      <circle cx="10" cy="150" r="5" fill="#ffb224" />
      <circle cx="390" cy="110" r="5" stroke="#ffb224" strokeWidth="2" />
      <path id="ft-route" d="M 10 150 C 120 20, 260 20, 390 110" fill="none" />
      <g className="ft-plane-svg">
        <path d="M 13 0 L -7 -8 L -3.5 0 L -7 8 Z" fill="#ffb224">
          <animateMotion dur="7s" repeatCount="indefinite" rotate="auto" keyPoints="0;1" keyTimes="0;1" calcMode="spline" keySplines="0.45 0.05 0.4 0.95">
            <mpath href="#ft-route" />
          </animateMotion>
        </path>
      </g>
    </svg>
  );
}

/** Full-bleed night-apron stage used by the public auth screens. `children` is the form side. */
function Brand() {
  return (
    <Link
      href="/"
      className="ft-rise inline-flex w-fit items-center gap-3 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-amber-300"
      style={{ '--ft-d': '0ms' }}
    >
      <span className="grid h-10 w-10 place-items-center rounded-xl bg-amber-400 text-xl text-slate-900 shadow-lg shadow-amber-500/30">
        <span aria-hidden="true">✈</span>
      </span>
      <span className="text-2xl font-semibold tracking-wide text-white" style={{ fontFamily: 'var(--font-ft-display)' }}>
        Flight Talk
      </span>
    </Link>
  );
}

export default function AuthStage({ children, hero = true, variant = 'split' }) {
  if (variant === 'center') {
    return (
      <div
        className={`ft-stage ${fontClasses}`}
        style={{ fontFamily: 'var(--font-ft-body), ui-sans-serif, system-ui, sans-serif' }}
      >
        <div className="ft-grid" aria-hidden="true" />
        <div className="ft-runway" aria-hidden="true" />
        <div className="mx-auto flex min-h-[calc(100dvh-2.75rem)] w-full max-w-4xl flex-col gap-10 px-5 pb-24 pt-6 sm:px-8">
          <Brand />
          <main className="flex flex-1 flex-col justify-center pb-6">{children}</main>
        </div>
      </div>
    );
  }
  return (
    <div
      className={`ft-stage ${fontClasses}`}
      style={{ fontFamily: 'var(--font-ft-body), ui-sans-serif, system-ui, sans-serif' }}
    >
      <div className="ft-grid" aria-hidden="true" />
      <div className="ft-runway" aria-hidden="true" />

      <div className="mx-auto grid min-h-[calc(100dvh-2.75rem)] w-full max-w-7xl grid-cols-1 gap-8 px-5 pb-20 pt-6 sm:px-8 lg:grid-cols-[1.1fr_0.9fr] lg:items-center lg:gap-14 lg:pb-16">
        {/* Brand + hero */}
        <section className="flex flex-col gap-8 lg:gap-10">
          <Link
            href="/"
            className="ft-rise inline-flex w-fit items-center gap-3 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-amber-300"
            style={{ '--ft-d': '0ms' }}
          >
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-amber-400 text-xl text-slate-900 shadow-lg shadow-amber-500/30">
              <span aria-hidden="true">✈</span>
            </span>
            <span
              className="text-2xl font-semibold tracking-wide text-white"
              style={{ fontFamily: 'var(--font-ft-display)' }}
            >
              Flight Talk
            </span>
          </Link>

          <p className="ft-rise max-w-sm text-base leading-relaxed text-slate-300 lg:hidden" style={{ '--ft-d': '100ms' }}>
            Chat, checklists and handovers for the ground crew.
          </p>

          {hero && (
            <div className="hidden flex-col gap-8 lg:flex">
              <div className="ft-rise" style={{ '--ft-d': '120ms' }}>
                <h1
                  className="max-w-xl text-6xl font-semibold leading-[0.95] tracking-tight text-white xl:text-7xl"
                  style={{ fontFamily: 'var(--font-ft-display)' }}
                >
                  Every turnaround,
                  <br />
                  <span className="text-amber-300">one conversation.</span>
                </h1>
                <p className="mt-5 max-w-md text-lg leading-relaxed text-slate-300">
                  Chat, checklists and handovers for the ground crew, tied to the flight they belong to.
                </p>
              </div>
              <div className="ft-rise" style={{ '--ft-d': '260ms' }}>
                <DepartureBoard />
              </div>
              <div className="ft-rise" style={{ '--ft-d': '380ms' }}>
                <FlightPath />
              </div>
            </div>
          )}
        </section>

        {/* Form side */}
        <section className="flex w-full justify-center lg:justify-end">{children}</section>
      </div>
    </div>
  );
}
